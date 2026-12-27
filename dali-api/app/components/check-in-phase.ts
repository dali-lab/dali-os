import { CHECK_IN_GRACE_MIN } from "~/calendar/lib/meeting-occurrences";
import { formatClock, formatDay, formatDayTime } from "~/components/meeting/attendance/attendance-copy";

export type CheckInWindow = { startIso: string; endIso: string };
export type CheckInPhase = "before" | "open" | "closed";

const GRACE_MS = CHECK_IN_GRACE_MIN * 60_000;

export function checkInOpensAt(window: CheckInWindow): Date {
  return new Date(new Date(window.startIso).getTime() - GRACE_MS);
}

/** The same window the check-in route enforces: 15 min before the start to 15 min after the end. */
export function checkInPhase(window: CheckInWindow | null | undefined, now: number): CheckInPhase {
  if (!window) return "open";
  if (now < checkInOpensAt(window).getTime()) return "before";
  if (now > new Date(window.endIso).getTime() + GRACE_MS) return "closed";
  return "open";
}

export function checkInOpensLine(window: CheckInWindow, now: number): string {
  const opens = checkInOpensAt(window).toISOString();
  const sameDay = formatDay(opens) === formatDay(new Date(now).toISOString());
  return `Check-in opens ${sameDay ? formatClock(opens) : formatDayTime(opens)}`;
}
