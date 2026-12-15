import { formatInTimeZone, getZonedYMD, isValidTimezone, ymdDayStartUtc, zoneLabel } from "~/lib/timezone";
import type { Slot } from "~/booking/lib/types";

const pad = (n: number) => String(n).padStart(2, "0");
const clean = (text: string) => text.replace(/[  ]/g, " ");

export type Month = { year: number; month: number };

export function detectTimezone(fallback: string): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && isValidTimezone(tz) ? tz : fallback;
  } catch {
    return fallback;
  }
}

export function ymdIn(date: string | Date, timezone: string): string {
  const { year, month, day } = getZonedYMD(new Date(date), timezone);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export const monthOf = (ymd: string): Month => ({ year: Number(ymd.slice(0, 4)), month: Number(ymd.slice(5, 7)) });
export const monthKey = ({ year, month }: Month) => `${year}-${pad(month)}`;
export const shiftMonth = ({ year, month }: Month, by: number): Month => {
  const index = year * 12 + (month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
};

export function monthRange(m: Month, timezone: string, now: Date): { from: Date; to: Date } | null {
  const start = ymdDayStartUtc(`${monthKey(m)}-01`, timezone);
  const next = shiftMonth(m, 1);
  const end = ymdDayStartUtc(`${monthKey(next)}-01`, timezone);
  if (!start || !end) return null;
  const from = start.getTime() < now.getTime() ? now : start;
  return end.getTime() > from.getTime() ? { from, to: end } : null;
}

export function groupSlotsByDay(slots: Slot[], timezone: string): Map<string, Slot[]> {
  const days = new Map<string, Slot[]>();
  for (const slot of [...slots].sort((a, b) => a.start.localeCompare(b.start))) {
    const key = ymdIn(slot.start, timezone);
    const list = days.get(key);
    if (list) list.push(slot);
    else days.set(key, [slot]);
  }
  return days;
}

export function monthWeeks({ year, month }: Month): (string | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const lead = first.getUTCDay();
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: length }, (_, i) => `${year}-${pad(month)}-${pad(i + 1)}`),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

export function stripDays(daysWithTimes: string[], from: string, count = 12): string[] {
  return daysWithTimes.filter((d) => d >= from).slice(0, count);
}

export function monthTitle(m: Month): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(m.year, m.month - 1, 1)),
  );
}

const noonUtc = (ymd: string) => new Date(`${ymd}T12:00:00Z`);

export const dayParts = (ymd: string) => ({
  weekday: new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(noonUtc(ymd)).toUpperCase(),
  day: Number(ymd.slice(8, 10)),
});

export const dayHeading = (ymd: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(noonUtc(ymd));

export const formatTime = (date: string | Date, timezone: string) =>
  clean(formatInTimeZone(date, timezone, { hour: "numeric", minute: "2-digit" }));

export function formatLong(start: string, end: string, timezone: string): string {
  const s = new Date(start);
  const e = new Date(end);
  const day = formatInTimeZone(s, timezone, { weekday: "long", month: "long", day: "numeric" });
  const startText = sameMeridiem(s, e, timezone) ? formatTime(s, timezone).replace(/ [AP]M$/, "") : formatTime(s, timezone);
  return `${day}, ${startText} to ${formatTime(e, timezone)} ${clean(zoneName(s, timezone))}`.trim();
}

function sameMeridiem(a: Date, b: Date, timezone: string) {
  const mer = (d: Date) => formatInTimeZone(d, timezone, { hour: "numeric", hour12: true }).slice(-2);
  return mer(a) === mer(b);
}

export function formatShort(start: string, timezone: string): string {
  const s = new Date(start);
  const day = formatInTimeZone(s, timezone, { weekday: "short", month: "short", day: "numeric" });
  return `${day} at ${formatTime(s, timezone)}`;
}

export function formatDayAt(start: string, timezone: string): string {
  const s = new Date(start);
  return `${formatInTimeZone(s, timezone, { weekday: "long", month: "short", day: "numeric" })}, ${formatTime(s, timezone)}`;
}

export function zoneName(date: Date, timezone: string): string {
  try {
    const long = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longGeneric" })
      .formatToParts(date)
      .find((p) => p.type === "timeZoneName")?.value;
    return long ?? zoneLabel(date, timezone);
  } catch {
    return zoneLabel(date, timezone);
  }
}

export function timezoneOptions(current: string): { value: string; label: string }[] {
  let zones: string[] = [];
  try {
    zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    zones = [];
  }
  const all = zones.includes(current) ? zones : [current, ...zones];
  return all.map((value) => ({ value, label: value.replace(/_/g, " ") }));
}

export function googleCalendarUrl(args: {
  title: string;
  start: string;
  end: string;
  details?: string;
  location?: string | null;
}): string {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: args.title,
    dates: `${stamp(args.start)}/${stamp(args.end)}`,
  });
  if (args.details) params.set("details", args.details);
  if (args.location) params.set("location", args.location);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function whereText(link: {
  locationKind: "Meet" | "InPerson" | "Phone";
  locationText: string | null;
  seats: number;
  kind: string;
}): string {
  if (link.locationKind === "Meet") {
    return link.kind === "OfficeHours" && link.seats > 1
      ? `Google Meet, up to ${link.seats} people per time`
      : "Google Meet, link in the invite";
  }
  if (link.locationKind === "InPerson") return link.locationText || "In person";
  return link.locationText ? `Phone call, ${link.locationText}` : "Phone call";
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function linkSummary(link: { kind: string; durations: number[]; seats: number }): string {
  const length = link.durations.length === 1 ? `${link.durations[0]} min` : `${link.durations.join(", ")} min`;
  return link.kind === "OfficeHours" ? `Office hours, ${length}, up to ${link.seats} people` : `One on one, ${length}`;
}
