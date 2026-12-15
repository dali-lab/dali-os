// Pure UTC-day math for the epics timeline.
//
// Epic/sprint dates are stored as UTC-midnight instants (date-only inputs
// serialized via toISOString), and the timeline's printed labels use the UTC
// calendar date. Bar geometry must therefore bucket instants into UTC days
// too — a local startOfDay() shifts bars a day early for viewers west of
// UTC while the labels stay put.

import { labWeeks, type LabWeek } from "~/lib/lab-weeks.shared";

export const DAY = 86_400_000;

/** UTC midnight (ms) of the UTC calendar day containing the instant. */
export function utcDayStart(t: number): number {
  return Math.floor(t / DAY) * DAY;
}

/** UTC midnight (ms) of the ISO instant's UTC calendar day. */
export function utcDayOf(iso: string): number {
  return utcDayStart(Date.parse(iso));
}

/**
 * The viewer's local calendar date, keyed as a UTC midnight — this is the
 * day column the "today" marker should sit on. (Plain utcDayStart(now)
 * would mark tomorrow's column for US evenings.)
 */
export function localTodayUtcDay(now: Date = new Date()): number {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Day-column offset of `iso` from a UTC-midnight range start. */
export function dayOffset(iso: string, rangeStartUtc: number): number {
  return (utcDayOf(iso) - rangeStartUtc) / DAY;
}

/** Inclusive width in days of the [startIso, endIso] span. */
export function daySpan(startIso: string, endIso: string): number {
  return (utcDayOf(endIso) - utcDayOf(startIso)) / DAY + 1;
}

/** A term's span as the timeline receives it (ISO instants). */
export type TimelineTermSpan = { code: string; startsAt: string; endsAt: string };

/** One fixed-length sprint band on the timeline's header grid. */
export type SprintBand = {
  /** UTC-midnight ms of the band's first day — stable React key. */
  key: number;
  /** Inclusive UTC-midnight ms of the band's last day. */
  end: number;
  label: string;
};

/** Lab weeks of a term span, as UTC-midnight ms. Week 0 is the stub before the first Monday. */
export function termLabWeeks(term: { startsAt: string; endsAt: string }): LabWeek[] {
  return labWeeks({ startMs: utcDayOf(term.startsAt), endMs: utcDayOf(term.endsAt) });
}

/**
 * Tile [min, max] with lab-week sprint bands.
 *
 * Inside a term the bands are the term's lab weeks (Monday start, week 0 for
 * the days before the first Monday, the short final stub folded into the last
 * week), so every surface that draws or counts weeks agrees on the edges. Days
 * outside every term get Monday-aligned "Wk of" bands cut at the term edges.
 *
 * `terms` must be oldest-first. `min`/`max` are UTC-midnight ms.
 */
export function sprintBands(
  min: number,
  max: number,
  terms: TimelineTermSpan[],
  fmtDay: (d: Date) => string,
): SprintBand[] {
  const weeks = terms.flatMap((t) => termLabWeeks(t));
  const starts = terms.map((t) => utcDayOf(t.startsAt)).sort((a, b) => a - b);
  const ends = terms.map((t) => utcDayOf(t.endsAt));
  const out: SprintBand[] = [];
  let t = min;
  while (t <= max) {
    const week = weeks.find((w) => t >= w.startMs && t <= w.endMs);
    if (week) {
      out.push({ key: week.startMs, end: Math.min(week.endMs, max), label: `Sprint ${week.week}` });
      t = week.endMs + DAY;
      continue;
    }
    const nextTermStart = starts.find((s) => s > t);
    const monday = t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
    const gapStart = Math.max(...ends.filter((e) => e < t), Number.NEGATIVE_INFINITY) + DAY;
    const key = Math.max(monday, gapStart);
    const weekEnd = monday + 7 * DAY - DAY;
    const end = Math.min(weekEnd, max, nextTermStart !== undefined ? nextTermStart - DAY : Infinity);
    out.push({ key, end, label: `Wk of ${fmtDay(new Date(key))}` });
    t = end + DAY;
  }
  return out;
}

/**
 * The fixed one-week bands a [startIso, endIso] span sits in.
 *
 * A record doesn't pick a sprint — a sprint is a week, so which ones a record
 * is in falls out of its dates.
 */
export function sprintBandsForSpan(
  startIso: string,
  endIso: string,
  terms: TimelineTermSpan[],
  fmtDay: (d: Date) => string,
): SprintBand[] {
  const from = utcDayOf(startIso);
  const to = utcDayOf(endIso);
  if (to < from) return [];
  const starts = terms.map((t) => utcDayOf(t.startsAt));
  const min = starts.length ? Math.min(from, ...starts) : from;
  return sprintBands(min, to, terms, fmtDay).filter((b) => b.end >= from);
}
