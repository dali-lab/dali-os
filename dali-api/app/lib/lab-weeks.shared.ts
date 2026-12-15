import { APPLICATION_TZ, getZonedYMD } from "~/lib/timezone";

export const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;

export type LabTermSpan = { startMs: number; endMs: number };

export type LabWeek = { week: number; startMs: number; endMs: number };

const MONDAY = 1;

export function utcDayMs(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

export function easternToday(now: Date = new Date()): number {
  const { year, month, day } = getZonedYMD(now, APPLICATION_TZ);
  return Date.UTC(year, month - 1, day);
}

export function firstWeekdayOnOrAfter(dayMs: number, weekday: number): number {
  const diff = (weekday - new Date(dayMs).getUTCDay() + 7) % 7;
  return dayMs + diff * DAY_MS;
}

export function labWeeks(term: LabTermSpan): LabWeek[] {
  const start = utcDayMs(term.startMs);
  const end = utcDayMs(term.endMs);
  if (end < start) return [];
  const firstMonday = firstWeekdayOnOrAfter(start, MONDAY);
  const weeks: LabWeek[] = [];
  if (firstMonday > start) weeks.push({ week: 0, startMs: start, endMs: Math.min(firstMonday - DAY_MS, end) });
  for (let startMs = firstMonday, week = 1; startMs <= end; startMs += WEEK_MS, week++) {
    weeks.push({ week, startMs, endMs: Math.min(startMs + WEEK_MS - DAY_MS, end) });
  }
  const last = weeks[weeks.length - 1];
  const previous = weeks[weeks.length - 2];
  if (last && previous && previous.week >= 1 && last.endMs - last.startMs < WEEK_MS - DAY_MS) {
    previous.endMs = last.endMs;
    weeks.pop();
  }
  return weeks;
}

export function labWeekOf(dayMs: number, term: LabTermSpan): LabWeek | null {
  const day = utcDayMs(dayMs);
  return labWeeks(term).find((w) => day >= w.startMs && day <= w.endMs) ?? null;
}

export function labWeekNumber(dayMs: number, term: LabTermSpan): number {
  const day = utcDayMs(dayMs);
  const weeks = labWeeks(term);
  const hit = weeks.find((w) => day >= w.startMs && day <= w.endMs);
  if (hit) return hit.week;
  const firstMonday = firstWeekdayOnOrAfter(utcDayMs(term.startMs), MONDAY);
  if (day < firstMonday) return 0;
  return Math.floor((day - firstMonday) / WEEK_MS) + 1;
}
