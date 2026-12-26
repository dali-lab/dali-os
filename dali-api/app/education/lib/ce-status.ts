import type { CECompletion, OfferingType } from "~/generated/prisma/client";
import { APPLICATION_TZ, zonedDayStartUtc } from "~/lib/timezone";

export const CE_OFFERING_TYPES: OfferingType[] = ["Workshop", "Miniseries"];

export type CeState = "auto" | "override" | "marked_incomplete" | "reflection_due" | "credit_due";

/** `Term.endDate` is stored as UTC midnight of the last day, which is still open. */
export function termClosesAt(endDate: Date): Date {
  return zonedDayStartUtc(endDate.getUTCFullYear(), endDate.getUTCMonth() + 1, endDate.getUTCDate() + 1, APPLICATION_TZ);
}

export function ceState(args: {
  hasCredit: boolean;
  reflected: boolean;
  completion: CECompletion | null;
}): CeState {
  if (args.completion === "Complete") return "override";
  if (args.completion === "NotComplete") return "marked_incomplete";
  if (args.hasCredit && args.reflected) return "auto";
  return args.hasCredit ? "reflection_due" : "credit_due";
}

export function isCeExempt(person: { isStaff: boolean; isAlum: boolean }): boolean {
  return person.isStaff || person.isAlum;
}

export function isCeComplete(state: CeState): boolean {
  return state === "auto" || state === "override";
}

export function ceStandingLine(state: CeState, termCode: string): string {
  if (isCeComplete(state)) return `Done for ${termCode}.`;
  if (state === "marked_incomplete") return `Core marked your CE credit for ${termCode} not complete.`;
  if (state === "reflection_due") return `One step left for ${termCode}: write a short reflection.`;
  return `Attend a workshop or miniseries session for ${termCode}, then write a short reflection.`;
}

export function automaticOutcome(hasCredit: boolean, reflected: boolean): string {
  const state = ceState({ hasCredit, reflected, completion: null });
  if (state === "auto") return "Automatic would be complete.";
  if (state === "reflection_due") return "Automatic would be not complete (no reflection yet).";
  return "Automatic would be not complete (no credit yet).";
}

export const CE_STATE_LABEL: Record<CeState, string> = {
  auto: "Auto",
  override: "Override",
  marked_incomplete: "Not complete",
  reflection_due: "Reflection due",
  credit_due: "Credit due",
};

export const CE_EARNED_ADMIN = "admin";
export const CE_EARNED_NONE = "none";
