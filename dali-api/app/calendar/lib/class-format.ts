// Client-safe helpers for "Classes this term" — the destination string codec
// and schedule summary. Kept out of member-class.server.ts (which imports
// prisma) so the manager UI can use them without leaking server code into the
// client bundle.

import { formatMinuteOfDay, weekdayLabel } from "./dartmouth-periods";
import type { ClassDestinationDTO, ClassMeetingDTO } from "./types";

/** Where a class should be written, parsed from the add-form's destination value. */
export type ClassDestination =
  | { kind: "local" }
  | { kind: "google-dedicated"; linkId: string }
  | { kind: "google-primary"; linkId: string }
  | { kind: "google-calendar"; linkId: string; calendarId: string };

/** Encode a destination as one form value ("local",
 *  "google:<linkId>:dedicated|primary", "google:<linkId>:cal:<calendarId>"). */
export function destinationValue(d: ClassDestinationDTO | ClassDestination): string {
  switch (d.kind) {
    case "local":
      return "local";
    case "google-dedicated":
      return `google:${d.linkId}:dedicated`;
    case "google-primary":
      return `google:${d.linkId}:primary`;
    case "google-calendar":
      return `google:${d.linkId}:cal:${d.calendarId}`;
  }
}

export function parseDestination(raw: string): ClassDestination | null {
  if (raw === "local") return { kind: "local" };
  const parts = raw.split(":");
  if (parts[0] === "google" && parts[1]) {
    const linkId = parts[1];
    if (parts[2] === "dedicated") return { kind: "google-dedicated", linkId };
    if (parts[2] === "primary") return { kind: "google-primary", linkId };
    if (parts[2] === "cal" && parts[3]) return { kind: "google-calendar", linkId, calendarId: parts[3] };
  }
  return null;
}

// ── Course autofill (Dartmouth timetable) ───────────────────────────────────

/** Strip Dartmouth's zero-padding from a course number ("052" → "52",
 *  "001" → "1") while leaving decimals/suffixes intact ("32.16"). Idempotent. */
export function normalizeCourseNumber(n: string): string {
  return n.trim().replace(/^0+(?=\d)/, "");
}

export function formatCourseTitle(c: { subject: string; number: string; title: string }): string {
  const head = [c.subject.trim(), normalizeCourseNumber(c.number)].filter(Boolean).join(" ");
  return [head, c.title.trim()].filter(Boolean).join(" ");
}

/** Autofill location from building + room, e.g. "Kemeny Hall 008". Empty string
 *  when neither is known (member fills it in). */
export function formatCourseLocation(c: { building?: string | null; room?: string | null }): string {
  return [c.building, c.room].map((s) => (s ?? "").trim()).filter(Boolean).join(" ");
}

/** Google event title for a class's X-hour, e.g. "COSC 52 · X-hour". */
export function xHourEventTitle(c: { title: string; subject?: string | null; courseNumber?: string | null }): string {
  const code = c.subject && c.courseNumber ? `${c.subject.trim()} ${normalizeCourseNumber(c.courseNumber)}` : c.title;
  return `${code} · X-hour`;
}

/** "MWF 10:10 AM–11:15 AM · Th X-hour" summary for a class. */
export function classScheduleSummary(meetings: ClassMeetingDTO[]): string {
  return meetings
    .map((m) => {
      if (m.kind === "xhour") return `${weekdayLabel(m.days)} X-hour`;
      return `${weekdayLabel(m.days)} ${formatMinuteOfDay(m.startMin)}–${formatMinuteOfDay(m.endMin)}`;
    })
    .join(" · ");
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function dayNames(days: number[]): string {
  return [...days].sort((a, b) => a - b).map((d) => DAY_NAMES[d]).join(", ");
}

function clockParts(min: number): { text: string; half: "am" | "pm" } {
  const h24 = Math.floor(min / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { text: `${h12}:${String(min % 60).padStart(2, "0")}`, half: h24 >= 12 ? "pm" : "am" };
}

export function timeRange(startMin: number, endMin: number): string {
  const a = clockParts(startMin);
  const b = clockParts(endMin);
  return a.half === b.half ? `${a.text} to ${b.text} ${b.half}` : `${a.text} ${a.half} to ${b.text} ${b.half}`;
}

export function meetingLine(m: { days: number[]; startMin: number; endMin: number }, location?: string | null): string {
  const when = `${dayNames(m.days)} ${timeRange(m.startMin, m.endMin)}`;
  return location ? `${when} · ${location}` : when;
}

export function classRowSummary(meetings: ClassMeetingDTO[]): string {
  const main = meetings.filter((m) => m.kind === "main").map((m) => meetingLine(m));
  const x = meetings.find((m) => m.kind === "xhour");
  return [...main, ...(x ? [`X-hour ${dayNames(x.days)}`] : [])].join(", ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDate(ymd: string): string {
  const [, m, d] = ymd.slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

export function dateRange(startYmd: string, endYmd: string): string {
  return `${shortDate(startYmd)} to ${shortDate(endYmd)}`;
}
