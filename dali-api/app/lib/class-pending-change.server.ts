import { createHash } from "node:crypto";
import type { PeriodMeeting } from "~/calendar/lib/dartmouth-periods";
import { sessionsToMeetings, type OfferingSession } from "~/calendar/lib/offering";
import type { ClassPendingChangeDTO } from "~/calendar/lib/types";
import { getZonedYMD } from "~/lib/timezone";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function offeringFingerprint(sessions: OfferingSession[]): string {
  const canon = sessions.map((s) => [
    s.isXHour,
    s.days,
    s.startMin,
    s.endMin,
    s.building ?? null,
    s.room ?? null,
    s.startDate ?? null,
    s.endDate ?? null,
  ]);
  return createHash("sha1").update(JSON.stringify(canon)).digest("hex").slice(0, 12);
}

const clock = (min: number) => ({
  text: `${Math.floor(min / 60) % 12 || 12}:${String(min % 60).padStart(2, "0")}`,
  meridiem: min >= 720 ? "pm" : "am",
});

function timeRange(start: number, end: number): string {
  const a = clock(start);
  const b = clock(end);
  return a.meridiem === b.meridiem
    ? `${a.text} to ${b.text} ${b.meridiem}`
    : `${a.text} ${a.meridiem} to ${b.text} ${b.meridiem}`;
}

const describeTimes = (ms: PeriodMeeting[]) =>
  ms
    .map(
      (m) =>
        `${m.kind === "xhour" ? "X-hour " : ""}${[...m.days].sort((x, y) => x - y).map((d) => DAY_NAMES[d]).join(", ")} ${timeRange(m.startMin, m.endMin)}`,
    )
    .join("; ");

const describeRooms = (ms: PeriodMeeting[]) =>
  [...new Set(ms.map((m) => m.location).filter((l): l is string => Boolean(l)))].join(" and ") || "no room";

function dayLabel(iso: string): string {
  const { month, day } = getZonedYMD(new Date(iso), "America/New_York");
  return `${MONTHS[month - 1]} ${day}`;
}

const describeDates = (ms: PeriodMeeting[]) => {
  const m = ms.find((x) => x.startDate && x.endDate);
  return m ? `${dayLabel(m.startDate as string)} to ${dayLabel(m.endDate as string)}` : "unset";
};

const timeKey = (ms: PeriodMeeting[]) =>
  JSON.stringify(ms.map((m) => `${m.kind}:${[...m.days].sort().join()}:${m.startMin}-${m.endMin}`).sort());
const roomKey = (ms: PeriodMeeting[]) => JSON.stringify(ms.map((m) => `${m.kind}:${m.location ?? ""}`).sort());
const dateKey = (ms: PeriodMeeting[]) =>
  JSON.stringify(ms.map((m) => `${m.kind}:${m.startDate ?? ""}|${m.endDate ?? ""}`).sort());

export type ClassPendingChange = { pendingChange: ClassPendingChangeDTO | null; kept: boolean };

export function computePendingChange(
  cls: { meetings: unknown; keptOfferingFingerprint: string | null },
  sessions: OfferingSession[],
): ClassPendingChange {
  const none: ClassPendingChange = { pendingChange: null, kept: false };
  const stored = Array.isArray(cls.meetings) ? (cls.meetings as PeriodMeeting[]) : [];
  if (sessions.length === 0 || stored.length === 0) return none;

  const fresh = sessionsToMeetings(sessions, stored.some((m) => m.kind === "xhour"));
  if (fresh.length === 0) return none;

  const kinds: ClassPendingChangeDTO["kinds"] = [];
  const summary: string[] = [];
  if (timeKey(stored) !== timeKey(fresh)) {
    kinds.push("time");
    summary.push(`Time is now ${describeTimes(fresh)} (was ${describeTimes(stored)}).`);
  }
  if (stored.some((m) => m.location !== undefined) && roomKey(stored) !== roomKey(fresh)) {
    kinds.push("room");
    summary.push(`Room is now ${describeRooms(fresh)} (was ${describeRooms(stored)}).`);
  }
  if (stored.some((m) => m.startDate || m.endDate) && dateKey(stored) !== dateKey(fresh)) {
    kinds.push("dates");
    summary.push(`Dates are now ${describeDates(fresh)} (was ${describeDates(stored)}).`);
  }
  if (kinds.length === 0) return none;

  const fingerprint = offeringFingerprint(sessions);
  if (cls.keptOfferingFingerprint === fingerprint) return { pendingChange: null, kept: true };
  return { pendingChange: { kinds, summary: summary.join(" "), offeringFingerprint: fingerprint }, kept: false };
}
