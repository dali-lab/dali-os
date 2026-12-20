import type { AttendanceStatus } from "~/calendar/lib/attendance-summary";
import type { AttendancePanelData } from "~/components/meeting/attendance/types";

export type PromptRank = "organizer" | "mentor" | "marker";

export const PROMPT_DELAY_MS: Record<PromptRank, number> = {
  organizer: 5 * 60_000,
  mentor: 5 * 60_000 + 20_000,
  marker: 5 * 60_000 + 40_000,
};

export const PROMPT_EARLY_TOLERANCE_MS = 2_000;

export function promptAskAt(occurrenceStart: Date, rank: PromptRank): Date {
  return new Date(occurrenceStart.getTime() + PROMPT_DELAY_MS[rank]);
}

export type PromptClaim = "mine" | "taken" | "none";

export type AttendancePromptPayload = {
  serverNow: string;
  rank: PromptRank;
  askAt: string;
  canScan: boolean;
  claim: PromptClaim;
  panel: AttendancePanelData;
};

export function needsMarking(
  rows: { userId: string; status: AttendanceStatus | null; optional: boolean }[], pendingUserIds: Iterable<string> = []): boolean {
  const pending = new Set(pendingUserIds);
  return rows.some((r) => r.status === null && !r.optional && !pending.has(r.userId));
}
