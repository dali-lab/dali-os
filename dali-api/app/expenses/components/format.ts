import { formatDateShort } from "~/lib/display";
import type { StatusMeaning } from "~/lib/status-meaning";
import type { ExpenseStatusValue } from "../lib/status";

export type PaidWithValue = "STAFF_CARD" | "OWN_CARD";

type StatusInput = { status: ExpenseStatusValue; paidWith: PaidWithValue | null; matched?: boolean };

export function statusPill({ status, paidWith, matched }: StatusInput): { label: string; tone: StatusMeaning } {
  switch (status) {
    case "DRAFT":
      return { label: "Draft", tone: "unset" };
    case "SUBMITTED":
      return { label: "In review", tone: "waiting" };
    case "RETURNED":
      return { label: "Needs changes", tone: "waiting" };
    case "PAID":
      return { label: "Paid", tone: "done" };
    case "APPROVED":
      if (paidWith === "STAFF_CARD") return { label: matched ? "Matched" : "Reviewed", tone: "done" };
      return { label: "Approved", tone: "done" };
  }
}

export function formatDay(value: string | Date | null | undefined): string {
  if (!value) return "No date";
  const iso = value instanceof Date ? value.toISOString() : value;
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return "No date";
  return formatDateShort(`${iso.slice(0, 10)}T12:00:00Z`, "UTC");
}

export function dayInputValue(value: string | Date | null | undefined): string {
  if (!value) return "";
  const iso = value instanceof Date ? value.toISOString() : value;
  return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : "";
}

export function cardLabel(card: { nickname: string; last4: string }): string {
  return `${card.nickname} ··${card.last4}`;
}

export function paidWithLabel(paidWith: PaidWithValue | null, card: { nickname: string; last4: string } | null): string {
  if (paidWith === "OWN_CARD") return "Personal card";
  if (paidWith === "STAFF_CARD" && card) return cardLabel(card);
  return "Not chosen";
}

export const RECEIPT_KIND_LABEL = {
  PAYMENT_PROOF: "Card slip",
  ITEMIZED: "Invoice",
  OTHER: "Other",
} as const;
