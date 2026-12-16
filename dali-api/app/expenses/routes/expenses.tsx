import { useLoaderData } from "react-router";
import type { Route } from "./+types/expenses";
import { prisma } from "~/lib/db.server";
import { ExpensesPage } from "../components/ExpensesPage";
import type { ActionResult } from "../components/types";
import type { ExpenseViewer } from "../lib/access";
import { ExpenseError } from "../lib/errors";
import {
  addReceipts,
  archiveCard,
  archiveCategory,
  createCard,
  createCategory,
  applyCardDefaultCategory,
  createFromReceipts,
  createNoReceipt,
  decideExpense,
  deleteExpense,
  importStatement,
  markPaid,
  matchCharge,
  submitExpense,
  undoStatementImport,
  unmatchCharge,
  updateCard,
  updateCategory,
  updateExpense,
  withdrawExpense,
  type UpdateExpenseInput,
} from "../lib/expenses.server";
import { parseMoneyToCents } from "../lib/money";
import { requestReceipt } from "../lib/reminders.server";
import { failure, guardExpenses } from "./guard.server";
import { loadExpensesPage } from "./page.server";

export const meta: Route.MetaFunction = () => [{ title: "Expenses · DALI OS" }];

export const handle = { breadcrumb: () => "Expenses" };

export function loader({ request }: Route.LoaderArgs) {
  return loadExpensesPage(request, "member");
}

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const optional = (form: FormData, key: string) => text(form, key) || null;

function parseJson<T>(form: FormData, key: string, fallback: T): T {
  const raw = form.get(key);
  if (typeof raw !== "string" || raw === "") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new ExpenseError("invalid", "That request wasn't understood.");
  }
}

type RawPatch = Record<string, unknown>;

export function toUpdateInput(raw: RawPatch): UpdateExpenseInput {
  const out: UpdateExpenseInput = {};
  const str = (k: string) => (raw[k] === null ? null : typeof raw[k] === "string" ? (raw[k] as string) : undefined);
  if ("merchant" in raw) out.merchant = str("merchant");
  if ("purpose" in raw) out.purpose = str("purpose");
  if ("categoryId" in raw) out.categoryId = str("categoryId") || null;
  if ("noReceiptReason" in raw) out.noReceiptReason = str("noReceiptReason");
  if ("cardId" in raw) out.cardId = str("cardId") || null;
  if ("paidWith" in raw) {
    if (raw.paidWith !== null && raw.paidWith !== "STAFF_CARD" && raw.paidWith !== "OWN_CARD") {
      throw new ExpenseError("invalid", "Choose how it was paid.");
    }
    out.paidWith = raw.paidWith as UpdateExpenseInput["paidWith"];
  }
  if ("purchasedAt" in raw) {
    const d = raw.purchasedAt;
    if (d !== null && d !== "" && !(typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d))) {
      throw new ExpenseError("invalid", "That date isn't valid.");
    }
    out.purchasedAt = d ? (d as string) : null;
  }
  if ("amount" in raw) {
    const a = raw.amount;
    if (a === null || a === "") out.totalCents = null;
    else {
      const cents = parseMoneyToCents(typeof a === "string" || typeof a === "number" ? a : null);
      if (cents === null) throw new ExpenseError("invalid", "That amount isn't valid.");
      out.totalCents = cents;
    }
  }
  if ("projectId" in raw) out.projectId = typeof raw.projectId === "string" && raw.projectId ? raw.projectId : null;
  if (Array.isArray(raw.attendeeIds)) out.attendeeIds = raw.attendeeIds.filter((x): x is string => typeof x === "string");
  return out;
}

async function applyPatch(viewer: ExpenseViewer, id: string, form: FormData): Promise<void> {
  const patch = toUpdateInput(parseJson<RawPatch>(form, "patch", {}));
  if (Object.keys(patch).length > 0) await updateExpense(viewer, id, patch);
}

async function applyLastChoice(viewer: ExpenseViewer, id: string): Promise<void> {
  const last = await prisma.expense.findFirst({
    where: { submitterId: viewer.userId, paidWith: { not: null }, id: { not: id } },
    orderBy: { createdAt: "desc" },
    select: { paidWith: true, cardId: true },
  });
  if (!last?.paidWith) return;
  try {
    await updateExpense(viewer, id, { paidWith: last.paidWith, cardId: last.cardId });
    if (last.cardId) await applyCardDefaultCategory(viewer, id);
  } catch (e) {
    if (!(e instanceof ExpenseError)) throw e;
  }
}

const ok = (body: Omit<Extract<ActionResult, { ok: true }>, "ok"> = {}) => Response.json({ ok: true, ...body });

function requireId(form: FormData, key = "id"): string {
  const id = text(form, key);
  if (!id) throw new ExpenseError("invalid", "That request wasn't understood.");
  return id;
}

async function run(viewer: ExpenseViewer, intent: string, form: FormData): Promise<Response> {
  switch (intent) {
    case "create": {
      const keys = parseJson<unknown[]>(form, "keys", []).filter((k): k is string => typeof k === "string");
      const cardId = optional(form, "cardId");
      const paidWith = optional(form, "paidWith");
      const created = await createFromReceipts(viewer, keys, {
        cardId,
        paidWith: paidWith === "STAFF_CARD" || paidWith === "OWN_CARD" ? paidWith : null,
      });
      if (!created.paidWith) await applyLastChoice(viewer, created.id);
      return ok({ expenseId: created.id });
    }
    case "create-no-receipt": {
      const paidWith = optional(form, "paidWith");
      const amount = optional(form, "amount");
      const cents = amount === null ? null : parseMoneyToCents(amount);
      if (amount !== null && cents === null) throw new ExpenseError("invalid", "That amount isn't valid.");
      const date = optional(form, "purchasedAt");
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ExpenseError("invalid", "That date isn't valid.");
      const created = await createNoReceipt(
        viewer,
        {
          merchant: optional(form, "merchant"),
          purchasedAt: date,
          totalCents: cents,
          purpose: optional(form, "purpose"),
          categoryId: optional(form, "categoryId"),
          paidWith: paidWith === "STAFF_CARD" || paidWith === "OWN_CARD" ? paidWith : null,
          cardId: optional(form, "cardId"),
        },
        text(form, "reason"),
        optional(form, "chargeId"),
      );
      return ok({ expenseId: created.id });
    }
    case "add-receipts": {
      const id = requireId(form);
      const keys = parseJson<unknown[]>(form, "keys", []).filter((k): k is string => typeof k === "string");
      await addReceipts(viewer, id, keys);
      return ok({ expenseId: id, message: "Receipt added." });
    }
    case "save": {
      const id = requireId(form);
      await applyPatch(viewer, id, form);
      return ok({ expenseId: id, message: "Saved." });
    }
    case "submit": {
      const id = requireId(form);
      await applyPatch(viewer, id, form);
      const resubmit = form.get("resubmit") === "1";
      const submitted = await submitExpense(viewer, id);
      if (resubmit) return ok({ expenseId: id, message: "Resubmitted." });
      return ok({ expenseId: id, message: submitted.paidWith === "STAFF_CARD" ? "Submitted for review." : "Submitted for approval." });
    }
    case "withdraw": {
      const id = requireId(form);
      await withdrawExpense(viewer, id);
      return ok({ expenseId: id, message: "Withdrawn. It's a draft again." });
    }
    case "delete": {
      await deleteExpense(viewer, requireId(form));
      return ok({ message: "Expense deleted." });
    }
    case "decide": {
      const id = requireId(form);
      const decision = text(form, "decision");
      if (decision !== "approve" && decision !== "return") throw new ExpenseError("invalid", "Approve or return the expense.");
      await applyPatch(viewer, id, form);
      const decided = await decideExpense(viewer, id, { decision, note: text(form, "note") });
      if (decision === "return") return ok({ expenseId: id, message: "Returned with your note." });
      return ok({ expenseId: id, message: decided.paidWith === "STAFF_CARD" ? "Marked reviewed." : "Approved." });
    }
    case "mark-paid": {
      const id = requireId(form);
      await markPaid(viewer, id);
      return ok({ expenseId: id, message: "Marked as paid." });
    }
    case "card-save": {
      const id = optional(form, "id");
      const input = {
        nickname: text(form, "nickname"),
        last4: text(form, "last4"),
        ownerId: text(form, "ownerId"),
        holderIds: parseJson<unknown[]>(form, "holderIds", []).filter((h): h is string => typeof h === "string"),
        holderGroupIds: parseJson<unknown[]>(form, "holderGroupIds", []).filter((h): h is string => typeof h === "string"),
        defaultCategoryId: optional(form, "defaultCategoryId"),
      };
      if (id) await updateCard(viewer, id, input);
      else await createCard(viewer, input);
      return ok({ message: id ? "Card saved." : "Card added." });
    }
    case "card-archive": {
      const result = await archiveCard(viewer, requireId(form), { confirm: form.get("confirm") === "1" });
      if (!result.archived) {
        return Response.json({ ok: false, error: "This card has expenses waiting on review.", needsConfirm: { submittedCount: result.submittedCount } } satisfies ActionResult, { status: 409 });
      }
      return ok({ archived: true, message: "Card archived." });
    }
    case "category-save": {
      const id = optional(form, "id");
      const input = {
        label: text(form, "label"),
        chartString: optional(form, "chartString"),
        hints: text(form, "hints").split(",").map((h) => h.trim()).filter(Boolean),
      };
      if (id) await updateCategory(viewer, id, input);
      else await createCategory(viewer, input);
      return ok({ message: id ? "Category saved." : "Category added." });
    }
    case "category-archive": {
      await archiveCategory(viewer, requireId(form));
      return ok({ message: "Category archived." });
    }
    case "import-statement": {
      const summary = await importStatement(viewer, requireId(form, "cardId"), String(form.get("csv") ?? ""), {
        date: text(form, "date"),
        merchant: text(form, "merchant"),
        amount: text(form, "amount"),
        ...(optional(form, "status") ? { status: text(form, "status") } : {}),
        invertSign: form.get("invertSign") === "1",
      });
      return ok({ summary });
    }
    case "undo-statement": {
      const { removed } = await undoStatementImport(viewer, requireId(form, "cardId"), requireId(form, "batchId"));
      return ok({ message: `Removed ${removed} charge${removed === 1 ? "" : "s"}.` });
    }
    case "match-charge": {
      await matchCharge(viewer, requireId(form, "expenseId"), requireId(form, "chargeId"));
      return ok({ message: "Matched." });
    }
    case "unmatch-charge": {
      await unmatchCharge(viewer, requireId(form, "expenseId"));
      return ok({ message: "Unmatched." });
    }
    case "request-receipt": {
      const userId = optional(form, "userId");
      const { notified } = await requestReceipt(viewer, requireId(form, "chargeId"), new Date(), { userId });
      const who = userId ? "They were" : "Card holders were";
      return ok({ message: notified > 0 ? `${who} asked for a receipt.` : `${who} asked recently.` });
    }
    default:
      return Response.json({ ok: false, error: "Unknown request." }, { status: 400 });
  }
}

export async function action({ request }: Route.ActionArgs) {
  const guard = await guardExpenses(request, { write: true, page: false });
  if (!guard.ok) return guard.response;
  const form = await request.formData();
  try {
    return await run(guard.viewer, text(form, "intent"), form);
  } catch (e) {
    return failure(e);
  }
}

export default function ExpensesRoute() {
  const data = useLoaderData<typeof loader>();
  return <ExpensesPage data={data} />;
}
