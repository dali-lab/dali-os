import type { IntentStatus } from "~/generated/prisma/enums";

export type IntentAnswer = "yes" | "unsure" | "no" | "none";
export type IntentFilter = "yes" | "unsure" | "none" | "all";

export const INTENT_FILTERS: readonly IntentFilter[] = ["yes", "unsure", "none", "all"];

export const INTENT_FILTER_LABEL: Record<IntentFilter, string> = {
  yes: "Said yes",
  unsure: "Unsure",
  none: "No intent response",
  all: "Everyone",
};

export const INTENT_ANSWER_LABEL: Record<IntentAnswer, string> = {
  yes: "Said yes",
  unsure: "Unsure",
  no: "Said no",
  none: "No intent response",
};

export function isIntentFilter(value: unknown): value is IntentFilter {
  return typeof value === "string" && (INTENT_FILTERS as readonly string[]).includes(value);
}

export function intentAnswer(status: IntentStatus | null | undefined): IntentAnswer {
  if (status === "Returning") return "yes";
  if (status === "Unsure") return "unsure";
  if (!status) return "none";
  return "no";
}

export function matchesIntentFilter(answer: IntentAnswer, filter: IntentFilter): boolean {
  return filter === "all" || answer === filter;
}

/** The view to start on: who said yes once anyone has answered intent for the term. */
export function defaultIntentFilter(hasIntent: boolean): IntentFilter {
  return hasIntent ? "yes" : "all";
}
