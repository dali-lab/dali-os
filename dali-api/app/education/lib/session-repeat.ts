import { expandOccurrences } from "~/calendar/lib/meeting-occurrences";

export const MAX_REPEAT_SESSIONS = 60;
const REPEAT_HORIZON_MS = 400 * 86_400_000;

export type SessionSlot = { datetime: Date; endsAt: Date };

export function expandSessionRepeat(
  start: Date,
  endsAt: Date,
  rule: string,
): SessionSlot[] {
  const trimmed = rule.trim().replace(/^RRULE:/i, "");
  if (!/^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)\b/i.test(trimmed) || trimmed.length > 500) return [];
  const durationMs = endsAt.getTime() - start.getTime();
  const occurrences = expandOccurrences(
    { selectedAt: start, durationMinutes: Math.round(durationMs / 60_000), recurrenceRule: trimmed },
    [],
    start,
    new Date(start.getTime() + REPEAT_HORIZON_MS),
  );
  return occurrences.slice(0, MAX_REPEAT_SESSIONS).map((o) => ({
    datetime: o.start,
    endsAt: new Date(o.start.getTime() + durationMs),
  }));
}
