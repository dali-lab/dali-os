import { formatDateShort, formatTimeOnly } from "~/lib/display";
import { APPLICATION_TZ, getZonedParts, ymdFromDate, zonedDateTimeLocalToUtc } from "~/lib/timezone";
import type { AttendanceSource, AttendanceStatus } from "~/calendar/lib/attendance-summary";
import type { PanelChange, PanelRow } from "./types";

export const TIMES_RULE = "Only the organizer, project mentors and Core see other people’s times.";

export function summaryLine(parts: [number, string][]): string {
  return parts
    .filter(([n]) => n > 0)
    .map(([n, label]) => `${n} ${label}`)
    .join(" · ");
}

export function statusWord(status: AttendanceStatus | null, late = false): string {
  if (status === "Here") return late ? "Here, late" : "Here";
  return status ?? "Not marked";
}

export function formatClock(iso: string): string {
  return formatTimeOnly(iso);
}

export function formatDay(iso: string): string {
  return formatDateShort(iso);
}

export function formatDayTime(iso: string): string {
  return `${formatDay(iso)}, ${formatClock(iso)}`;
}

export function shortName(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]}.` : (first ?? name);
}

export function minutesAfter(iso: string, startIso: string): number {
  return Math.round((new Date(iso).getTime() - new Date(startIso).getTime()) / 60_000);
}

function sinceStart(iso: string, startIso: string): string {
  const min = minutesAfter(iso, startIso);
  if (min > 0) return `${min} min after the start`;
  if (min < 0) return `${-min} min before the start`;
  return "at the start";
}

export function recordedLine(
  source: AttendanceSource | null,
  status: AttendanceStatus | null,
  markedByName: string | null,
): string | null {
  switch (source) {
    case "SelfCheckIn":
      return "Checked in";
    case "Scan":
      return "Pass scanned";
    case "System":
      return status === "Absent" ? "Marked absent when check-in closed" : "Marked automatically";
    case "Marker":
      return markedByName ? `Marked by ${markedByName}` : "Marked";
    default:
      return null;
  }
}

function changeLine(c: PanelChange): string {
  const who = c.actorName ? ` by ${c.actorName}` : "";
  const when = c.at ? `, ${formatDayTime(c.at)}` : "";
  if (c.fromStatus === null) return `Marked ${statusWord(c.toStatus, c.toLate).toLowerCase()}${who}${when}`;
  if (c.fromStatus === c.toStatus) return `Changed${who}${when}`;
  return `Changed from ${statusWord(c.fromStatus, c.fromLate)}${who}${when}`;
}

function beforeLine(c: PanelChange): string {
  const when = c.at ? `, ${formatDayTime(c.at)}` : "";
  const how =
    c.source === "System"
      ? "marked absent when check-in closed"
      : c.source === "SelfCheckIn"
        ? "checked in"
        : c.source === "Scan"
          ? "pass scanned"
          : `marked ${statusWord(c.toStatus, c.toLate).toLowerCase()}${c.actorName ? ` by ${c.actorName}` : ""}`;
  const tail = c.source === "System" ? " No check-in or pass scan." : "";
  return `Before: ${how}${when}.${tail}`;
}

/** "Changed from Absent by X" already says a marker set the old status; Before only helps when it was recorded another way or by someone else. */
function beforeAddsSomething(before: PanelChange, last: PanelChange): boolean {
  return before.source !== "Marker" || before.actorName !== last.actorName;
}

export type HoverCard = { title: string; lines: string[]; footnote: string | null };

/** Everything the hover card says about one row. Times are already stripped server-side for viewers who can't see them. */
export function hoverCard(row: PanelRow, startIso: string): HoverCard {
  const parts = [statusWord(row.status, row.late)];
  if (row.status === "Here" && !row.late) parts[0] = "Here, on time";
  if (row.status === "Here" && row.late && row.arrivedAt) parts.push(`arrived ${formatClock(row.arrivedAt)}`);
  if (row.markedAfterMeeting) parts.push("marked after the meeting");

  const lines: string[] = [];
  const recorded = recordedLine(row.source, row.status, row.markedByName);
  const last = row.lastChange && row.lastChange.fromStatus !== null ? row.lastChange : null;
  const firstIn = row.checkedInAt && (row.source === "SelfCheckIn" || row.source === "Scan") ? row.checkedInAt : null;
  const markedAt = row.source === "Marker" && !last ? row.markedAt : null;
  if (recorded) {
    if (firstIn) lines.push(`${recorded} ${formatClock(firstIn)}, ${sinceStart(firstIn, startIso)}`);
    else if (markedAt) lines.push(`${recorded}, ${formatDayTime(markedAt)}`);
    else lines.push(recorded);
  }
  if (row.reason) lines.push(`Reason: ${row.reason}`);
  if (last) {
    lines.push(changeLine(last));
    if (last.reason && last.reason !== row.reason) lines.push(`Reason: ${last.reason}`);
  }
  const before = last && row.before && beforeAddsSomething(row.before, last) ? beforeLine(row.before) : null;
  return { title: parts.join(" · "), lines, footnote: before };
}

/** The line a row shows inline, beside the name. */
export function inlineNote(row: PanelRow, viewerId: string): string | null {
  if (row.userId === viewerId && row.status === "Here") {
    const t = row.checkedInAt ?? row.arrivedAt;
    if (t && (row.source === "SelfCheckIn" || row.source === "Scan")) return `You checked in at ${formatClock(t)}`;
  }
  if (row.markedAfterMeeting && row.markedByName) return `${shortName(row.markedByName)} marked this after the meeting`;
  return null;
}

export function conflictMessage(name: string, status: AttendanceStatus | null, late: boolean, byName: string | null): string {
  const word = status === null ? "not marked" : statusWord(status, late);
  return byName ? `${name} was just marked ${word} by ${byName}.` : `${name} was just marked ${word}.`;
}

export function turnOffSelfCheckInLine(checkedIn: number): string {
  const kept =
    checkedIn === 0
      ? "Nobody has checked in yet."
      : checkedIn === 1
        ? "The 1 person who already checked in stays checked in."
        : `The ${checkedIn} people who already checked in stay checked in.`;
  return `The QR code and check-in link stop working, and walk-ins aren’t added anymore. ${kept} You can turn it back on later.`;
}

export function lockedLine(endsAtIso: string): string {
  return `Changes closed ${formatDay(endsAtIso)}. Core can still change this.`;
}

export function deadlineLine(endsAtIso: string): string {
  return `You can change this until ${formatDayTime(endsAtIso)}.`;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** "HH:mm" in Eastern, the zone `formatClock` shows, for a TimeField. */
export function clockValue(iso: string): string {
  const { hour, minute } = getZonedParts(new Date(iso), APPLICATION_TZ);
  return `${pad2(hour)}:${pad2(minute)}`;
}

/** The arrival instant for a picked "HH:mm" on the sitting's day. */
export function arrivalIso(startIso: string, hhmm: string): string | null {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const day = ymdFromDate(new Date(startIso), APPLICATION_TZ);
  return zonedDateTimeLocalToUtc(`${day}T${hhmm}`, APPLICATION_TZ)?.toISOString() ?? null;
}

/** A reasonable first guess at a late arrival: the late cutoff, or the end if the sitting is shorter. */
export function defaultArrival(startIso: string, endIso: string): string {
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  return new Date(Math.min(start + 15 * 60_000, Math.max(start, end - 60_000))).toISOString();
}
