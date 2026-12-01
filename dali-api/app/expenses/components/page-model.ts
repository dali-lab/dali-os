import type { ExpenseRow } from "./types";

export const TAB_LABELS = { yours: "Your expenses", approvals: "Approvals", all: "All expenses", cards: "Cards" } as const;

export function nextInQueue(rows: ExpenseRow[], currentId: string): string | null {
  return rows.find((r) => r.id !== currentId && r.status === "SUBMITTED")?.id ?? null;
}

export type PaidFilter = "all" | "STAFF_CARD" | "OWN_CARD";

export function filterRows(rows: ExpenseRow[], filter: PaidFilter): ExpenseRow[] {
  return filter === "all" ? rows : rows.filter((r) => r.paidWith === filter);
}

export function expenseStats(rows: ExpenseRow[]): { waiting: number; owedCents: number } {
  return {
    waiting: rows.filter((r) => r.status === "SUBMITTED").length,
    owedCents: rows
      .filter((r) => r.status === "APPROVED" && r.paidWith === "OWN_CARD")
      .reduce((sum, r) => sum + (r.totalCents ?? 0), 0),
  };
}


export type AllPage = { page: number; pageSize: number; total: number };

export function allPageSummary({ page, pageSize, total }: AllPage, shown: number): string {
  if (total === 0) return "";
  const first = (page - 1) * pageSize + 1;
  const noun = total === 1 ? "expense" : "expenses";
  if (shown === 0) return `${total.toLocaleString()} ${noun}`;
  return `${first.toLocaleString()}-${(first + shown - 1).toLocaleString()} of ${total.toLocaleString()} ${noun}`;
}

export function pageHref(params: URLSearchParams, page: number): string {
  const next = new URLSearchParams(params);
  next.delete("expense");
  if (page > 1) next.set("page", String(page));
  else next.delete("page");
  return `?${next.toString()}`;
}
