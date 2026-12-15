import { prisma } from "~/lib/db.server";
import { isFeatureEnabledForEveryone } from "~/lib/feature-flags.server";
import { notify } from "~/lib/notify.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import { cardHolderIds } from "./card-holders.server";
import { canImportStatement, type ExpenseViewer } from "./access";
import { ExpenseError } from "./errors";
import { approverUserIds, expenseLink } from "./expenses.server";
import { formatCents, parseMoneyToCents } from "./money";

const DAY_MS = 86_400_000;
export const UNPAID_DEFAULT_DAYS = 14;
const UNPAID_CAP = 200;

export function receiptRequestLink(chargeId: string): string {
  return `/expenses?charge=${chargeId}`;
}

export async function requestReceipt(
  actor: ExpenseViewer,
  chargeId: string,
  now: Date = new Date(),
  opts: { userId?: string | null } = {},
): Promise<{ notified: number }> {
  const charge = await prisma.cardStatementCharge.findUnique({
    where: { id: chargeId },
    select: {
      id: true,
      merchant: true,
      amount: true,
      cardId: true,
      expense: { select: { id: true } },
      card: { select: { id: true, nickname: true, ownerId: true, holderIds: true, holderGroupIds: true } },
    },
  });
  if (!charge || !canImportStatement(actor, charge.cardId)) throw new ExpenseError("not_found", "That charge wasn't found.");
  if (charge.expense) throw new ExpenseError("invalid", "That charge already has an expense.");

  const holders = await cardHolderIds(charge.card);
  if (opts.userId && !holders.includes(opts.userId)) throw new ExpenseError("invalid", "That person doesn't hold this card.");
  const candidates = (opts.userId ? [opts.userId] : holders).filter((id) => id !== actor.userId);

  const link = receiptRequestLink(chargeId);
  const recent = await prisma.notification.findMany({
    where: { eventType: "expense.needs_receipt", link, recipientUserId: { in: candidates }, createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
    select: { recipientUserId: true },
  });
  const alreadyAsked = new Set(recent.map((n) => n.recipientUserId));
  const recipients = candidates.filter((id) => !alreadyAsked.has(id));
  if (recipients.length === 0) return { notified: 0 };

  const cents = parseMoneyToCents(charge.amount.toString());
  const amount = cents === null ? "" : ` (${formatCents(cents)})`;
  await notify({
    eventType: "expense.needs_receipt",
    createdByUserId: actor.userId,
    message: {
      title: `Receipt needed: ${charge.merchant}${amount}`,
      body: `A charge on ${charge.card.nickname} has no receipt yet. Upload one or say why there isn't one.`,
      link,
      dedupKey: `expense-needs-receipt:${chargeId}:${Math.floor(now.getTime() / DAY_MS)}`,
    },
    recipients: recipients.map((userId) => ({ userId })),
  });
  return { notified: recipients.length };
}

export async function runUnpaidExpenseReminders({ now, settings }: JobContext): Promise<JobResult> {
  if (!(await isFeatureEnabledForEveryone("expenses"))) return { items: 0, note: "expenses flag is off" };

  const days = Math.max(1, Math.floor(settings.unpaidAfterDays ?? UNPAID_DEFAULT_DAYS));
  const cutoff = new Date(now.getTime() - days * DAY_MS);
  const expenses = await prisma.expense.findMany({
    where: { status: "APPROVED", paidWith: "OWN_CARD", decidedAt: { lte: cutoff } },
    select: { id: true, merchant: true, total: true, decidedAt: true, submitter: { select: { firstName: true, lastName: true } } },
    orderBy: { decidedAt: "asc" },
    take: UNPAID_CAP,
  });
  if (expenses.length === 0) return { items: 0 };

  const staff = await prisma.adminMembership.findMany({ where: { isStaff: true }, select: { userId: true } });
  if (staff.length === 0) {
    throw new Error(`No staff to notify about ${expenses.length} unpaid expense${expenses.length === 1 ? "" : "s"}`);
  }
  const recipients = staff.map((s) => ({ userId: s.userId }));

  const failures = jobFailures("expense-unpaid-reminders");
  let items = 0;
  for (const e of expenses) {
    const waited = Math.floor((now.getTime() - (e.decidedAt as Date).getTime()) / DAY_MS);
    const interval = Math.floor(waited / days);
    const cents = e.total === null ? null : parseMoneyToCents(e.total.toString());
    const who = `${e.submitter.firstName} ${e.submitter.lastName}`.trim();
    try {
      const res = await notify({
        eventType: "expense.unpaid_reminder",
        message: {
          title: `Not paid back yet: ${[e.merchant ?? "Expense", cents === null ? null : formatCents(cents)].filter(Boolean).join(" ")}`,
          body: `${who}'s approved expense has been waiting ${waited} days for payment.`,
          link: `/expenses?expense=${e.id}`,
          dedupKey: `expense-unpaid:${e.id}:${interval}`,
        },
        recipients,
      });
      if (res.inApp + res.emailed + res.slackDmed > 0) items += 1;
    } catch (err) {
      failures.record(`expense ${e.id}`, err);
    }
  }
  const note = expenses.length === UNPAID_CAP ? `checked only the oldest ${UNPAID_CAP} expenses` : undefined;
  return { items, ...failures.result(), note };
}

const FLAG_OFF = { items: 0, note: "expenses flag is off" };
const REMINDER_CAP = 200;
const titleFor = (e: { merchant: string | null; total: { toString(): string } | null }) => {
  const cents = e.total === null ? null : parseMoneyToCents(e.total.toString());
  return [e.merchant ?? "Expense", cents === null ? null : formatCents(cents)].filter(Boolean).join(" ");
};
const atLeast1 = (v: number | undefined, fallback: number) => Math.max(1, Math.floor(v ?? fallback));

export async function runReviewReminders({ now, settings }: JobContext): Promise<JobResult> {
  if (!(await isFeatureEnabledForEveryone("expenses"))) return FLAG_OFF;
  const afterDays = atLeast1(settings.afterDays, 3);
  const everyDays = atLeast1(settings.everyDays, 7);
  const expenses = await prisma.expense.findMany({
    where: { status: "SUBMITTED", submittedAt: { lte: new Date(now.getTime() - afterDays * DAY_MS) } },
    select: {
      id: true,
      submitterId: true,
      paidWith: true,
      merchant: true,
      total: true,
      submittedAt: true,
      card: { select: { ownerId: true, archivedAt: true } },
    },
    orderBy: { submittedAt: "asc" },
    take: REMINDER_CAP,
  });

  const failures = jobFailures("expense-review-reminders");
  let items = 0;
  for (const e of expenses) {
    const waited = Math.floor((now.getTime() - (e.submittedAt as Date).getTime()) / DAY_MS);
    const bucket = Math.floor((waited - afterDays) / everyDays);
    try {
      const approvers = await approverUserIds(e);
      if (approvers.length === 0) continue;
      const res = await notify({
        eventType: "expense.review_reminder",
        message: {
          title: `Waiting for review: ${titleFor(e)}`,
          body: `This expense has been waiting ${waited} days for a decision.`,
          link: expenseLink(e.id),
          dedupKey: `expense-review:${e.id}:${bucket}`,
        },
        recipients: approvers.map((userId) => ({ userId })),
      });
      if (res.inApp + res.emailed + res.slackDmed > 0) items += 1;
    } catch (err) {
      failures.record(`expense ${e.id}`, err);
    }
  }
  const note = expenses.length === REMINDER_CAP ? `checked only the oldest ${REMINDER_CAP} expenses` : undefined;
  return { items, ...failures.result(), note };
}

export async function runFilerNudges({ now, settings }: JobContext): Promise<JobResult> {
  if (!(await isFeatureEnabledForEveryone("expenses"))) return FLAG_OFF;
  const idleDays = atLeast1(settings.idleDays, 7);
  const expenses = await prisma.expense.findMany({
    where: { status: { in: ["DRAFT", "RETURNED"] }, updatedAt: { lte: new Date(now.getTime() - idleDays * DAY_MS) } },
    select: { id: true, submitterId: true, status: true, merchant: true, total: true, updatedAt: true },
    orderBy: { updatedAt: "asc" },
    take: REMINDER_CAP,
  });

  const failures = jobFailures("expense-filer-nudges");
  let items = 0;
  for (const e of expenses) {
    const bucket = Math.floor((now.getTime() - e.updatedAt.getTime()) / (idleDays * DAY_MS));
    const returned = e.status === "RETURNED";
    try {
      const res = await notify({
        eventType: "expense.idle_nudge",
        message: {
          title: `${returned ? "Still returned" : "Not submitted yet"}: ${titleFor(e)}`,
          body: returned
            ? "Fix what the approver asked for and submit it again, or delete it."
            : "Finish it and submit it for review, or delete it if you don't need it.",
          link: expenseLink(e.id),
          dedupKey: `expense-idle:${e.id}:${e.updatedAt.getTime()}:${bucket}`,
        },
        recipients: [{ userId: e.submitterId }],
      });
      if (res.inApp + res.emailed + res.slackDmed > 0) items += 1;
    } catch (err) {
      failures.record(`expense ${e.id}`, err);
    }
  }
  const note = expenses.length === REMINDER_CAP ? `checked only the ${REMINDER_CAP} longest idle expenses` : undefined;
  return { items, ...failures.result(), note };
}

export async function runStatementReminders({ now, settings }: JobContext): Promise<JobResult> {
  if (!(await isFeatureEnabledForEveryone("expenses"))) return FLAG_OFF;
  const day = Math.min(28, atLeast1(settings.dayOfMonth, 5));
  if (now.getUTCDate() < day) return { items: 0 };
  const month = now.toISOString().slice(0, 7);
  const cards = await prisma.expenseCard.findMany({
    where: { archivedAt: null },
    select: { id: true, nickname: true, last4: true, ownerId: true },
    orderBy: { createdAt: "asc" },
    take: REMINDER_CAP,
  });

  const failures = jobFailures("expense-statement-reminders");
  let items = 0;
  for (const c of cards) {
    try {
      const res = await notify({
        eventType: "expense.statement_reminder",
        message: {
          title: `Upload this month's statement for ${c.nickname} \u00b7\u00b7${c.last4}`,
          body: "Importing the statement lets charges match their expenses.",
          link: `/core/expenses?tab=cards&card=${c.id}`,
          dedupKey: `expense-statement:${c.id}:${month}`,
        },
        recipients: [{ userId: c.ownerId }],
      });
      if (res.inApp + res.emailed + res.slackDmed > 0) items += 1;
    } catch (err) {
      failures.record(`card ${c.id}`, err);
    }
  }
  const note = cards.length === REMINDER_CAP ? `checked only the first ${REMINDER_CAP} cards` : undefined;
  return { items, ...failures.result(), note };
}
