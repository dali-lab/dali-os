import { randomUUID } from "node:crypto";
import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, SYSTEM, withEvents } from "~/lib/events/emit.server";
import { recordChargeMatch } from "./charge-match.server";
import { prisma } from "~/lib/db.server";
import { canApproveExpense, canImportStatement, canViewCard, type ExpenseViewer } from "./access";
import { ExpenseError } from "./errors";
import { findRefundOriginal, matchCharges, type MatchCharge, type MatchExpense } from "./matching";
import { centsToDecimalString, parseMoneyToCents } from "./money";
import type { StatementMapping } from "./statement-csv";
import { parseStatementWithFingerprints } from "./statement-csv.server";

export type ImportSummary = {
  imported: number;
  skipped: number;
  skippedPending: number;
  batchId: string | null;
  matched: number;
  needsReceipt: number;
  notOnStatement: number;
  ambiguous: number;
  errors: { line: number; message: string }[];
};

const MATCHABLE_STATUSES: ("SUBMITTED" | "APPROVED")[] = ["SUBMITTED", "APPROVED"];

const cents = (v: { toString(): string }) => parseMoneyToCents(v.toString()) ?? 0;

async function assertCard(cardId: string): Promise<void> {
  const card = await prisma.expenseCard.findUnique({ where: { id: cardId }, select: { id: true } });
  if (!card) throw new ExpenseError("not_found", "Card not found.");
}

function toMatchExpense(e: {
  id: string;
  cardId: string | null;
  merchant: string | null;
  purchasedAt: Date | null;
  total: { toString(): string } | null;
  extraction: unknown;
}): MatchExpense | null {
  if (!e.cardId || !e.purchasedAt || e.total === null) return null;
  const amounts = ((e.extraction ?? {}) as { amounts?: { subtotalCents?: number | null; taxCents?: number | null; tipCents?: number | null } }).amounts;
  return {
    id: e.id,
    cardId: e.cardId,
    merchant: e.merchant ?? "",
    purchasedAt: e.purchasedAt,
    totalCents: cents(e.total),
    subtotalCents: amounts?.subtotalCents ?? null,
    taxCents: amounts?.taxCents ?? null,
    tipCents: amounts?.tipCents ?? null,
  };
}

export async function runAutoMatch(cardId: string) {
  const [chargeRows, expenseRows] = await Promise.all([
    prisma.cardStatementCharge.findMany({ where: { cardId, expense: { is: null } } }),
    prisma.expense.findMany({
      where: { cardId, paidWith: "STAFF_CARD", status: { in: MATCHABLE_STATUSES }, statementChargeId: null },
      select: { id: true, cardId: true, merchant: true, purchasedAt: true, total: true, extraction: true },
    }),
  ]);
  const charges: MatchCharge[] = chargeRows.map((c) => ({
    id: c.id,
    cardId: c.cardId,
    merchant: c.merchant,
    postedAt: c.postedAt,
    amountCents: cents(c.amount),
  }));
  const expenses = expenseRows.map(toMatchExpense).filter((e): e is MatchExpense => e !== null);
  const outcome = matchCharges(charges, expenses);

  let matched = 0;
  const linked = new Set<string>();
  for (const m of outcome.matches) {
    try {
      const didLink = await recordChargeMatch({
        expenseId: m.expenseId,
        chargeId: m.chargeId,
        where: { status: { in: MATCHABLE_STATUSES }, statementChargeId: null },
        actor: SYSTEM,
      });
      if (didLink) {
        matched++;
        linked.add(m.chargeId);
      }
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
    }
  }
  const ambiguousChargeIds = new Set(outcome.ambiguousCharges.map((a) => a.chargeId));
  return {
    matched,
    needsReceipt: outcome.unmatchedChargeIds.filter((id) => !linked.has(id)).length,
    notOnStatement: outcome.unmatchedExpenseIds.length + expenseRows.length - expenses.length,
    ambiguous: ambiguousChargeIds.size + outcome.ambiguousExpenses.length,
  };
}

export async function importStatement(
  actor: ExpenseViewer,
  cardId: string,
  csvText: string,
  mapping: StatementMapping,
): Promise<ImportSummary> {
  if (!canImportStatement(actor, cardId)) throw new ExpenseError("forbidden", "Only the card owner or Core can import a statement.");
  await assertCard(cardId);

  const parsed = parseStatementWithFingerprints(csvText, mapping);
  if (parsed.rows.length === 0 && parsed.skippedPending === 0) {
    throw new ExpenseError("invalid", parsed.errors[0]?.message ?? "No charges found in that file.");
  }

  const existing = await prisma.cardStatementCharge.findMany({
    where: { cardId, fingerprint: { in: parsed.rows.map((r) => r.fingerprint) } },
    select: { fingerprint: true },
  });
  const known = new Set(existing.map((e) => e.fingerprint));
  const fresh = parsed.rows.filter((r) => !known.has(r.fingerprint));

  const batchId = randomUUID();
  const created = await withEvents(async (db) => {
    const rows = await db.cardStatementCharge.createManyAndReturn({
      data: fresh.map((r) => ({
        cardId,
        postedAt: r.postedAt,
        merchant: r.merchant,
        amount: centsToDecimalString(r.amountCents),
        fingerprint: r.fingerprint,
        rawRow: r.rawRow as Prisma.InputJsonValue,
        importedById: actor.userId,
        importBatchId: batchId,
      })),
      skipDuplicates: true,
    });

    const refunds = rows.filter((c) => cents(c.amount) < 0);
    if (refunds.length > 0) {
      const originals = await db.cardStatementCharge.findMany({
        where: { cardId, amount: { in: refunds.map((r) => centsToDecimalString(-cents(r.amount))) } },
      });
      const pool: MatchCharge[] = originals.map((c) => ({ id: c.id, cardId, merchant: c.merchant, postedAt: c.postedAt, amountCents: cents(c.amount) }));
      for (const refund of refunds) {
        const originalId = findRefundOriginal(
          { id: refund.id, cardId, merchant: refund.merchant, postedAt: refund.postedAt, amountCents: cents(refund.amount) },
          pool,
        );
        if (originalId) await db.cardStatementCharge.update({ where: { id: refund.id }, data: { refundOfChargeId: originalId } });
      }
    }

    if (rows.length > 0) {
      await emit(db, {
        type: "expense.statement.imported",
        entityId: cardId,
        actor: memberActor(actor.userId),
        data: { imported: rows.length, skipped: parsed.rows.length - rows.length },
      });
    }
    return rows;
  });

  const match = await runAutoMatch(cardId);
  return {
    imported: created.length,
    skipped: parsed.rows.length - created.length,
    skippedPending: parsed.skippedPending,
    batchId: created.length > 0 ? batchId : null,
    errors: parsed.errors,
    ...match,
  };
}

export async function latestImportBatch(cardId: string): Promise<{ id: string; count: number; importedAt: Date } | null> {
  const latest = await prisma.cardStatementCharge.findFirst({
    where: { cardId, importBatchId: { not: null } },
    orderBy: { importedAt: "desc" },
    select: { importBatchId: true, importedAt: true },
  });
  if (!latest?.importBatchId) return null;
  const count = await prisma.cardStatementCharge.count({ where: { cardId, importBatchId: latest.importBatchId } });
  return { id: latest.importBatchId, count, importedAt: latest.importedAt };
}

export async function undoStatementImport(actor: ExpenseViewer, cardId: string, batchId: string): Promise<{ removed: number }> {
  if (!canImportStatement(actor, cardId)) throw new ExpenseError("forbidden", "Only the card owner or Core can undo a statement upload.");
  await assertCard(cardId);
  const removed = await withEvents(async (db) => {
    const r = await db.cardStatementCharge.deleteMany({ where: { cardId, importBatchId: batchId } });
    if (r.count === 0) throw new ExpenseError("not_found", "That upload wasn't found.");
    await emit(db, {
      type: "expense.statement.undone",
      entityId: cardId,
      actor: memberActor(actor.userId),
      data: { removed: r.count },
    });
    return r.count;
  });
  return { removed };
}

export type ChargeState = "matched" | "waiting" | "needs_receipt" | "refund";

export async function listCharges(
  actor: ExpenseViewer,
  cardId: string,
  opts: { state?: ChargeState; limit?: number } = {},
) {
  if (!canViewCard(actor, cardId)) throw new ExpenseError("forbidden", "Only the card owner or Core can see a card's charges.");
  const rows = await prisma.cardStatementCharge.findMany({
    where: { cardId },
    include: { expense: { select: { id: true, merchant: true, submitterId: true, status: true, paidWith: true, cardId: true } } },
    orderBy: { postedAt: "desc" },
    take: Math.min(opts.limit ?? 500, 1000),
  });
  const charges = rows.map(({ amount, rawRow: _raw, ...c }) => {
    const amountCents = cents(amount);
    const state: ChargeState =
      amountCents < 0 ? "refund" : c.expense ? (c.expense.status === "SUBMITTED" ? "waiting" : "matched") : "needs_receipt";
    const canReview = state === "waiting" && c.expense !== null && canApproveExpense(actor, c.expense);
    return { ...c, amountCents, state, canReview };
  });
  return opts.state ? charges.filter((c) => c.state === opts.state) : charges;
}
