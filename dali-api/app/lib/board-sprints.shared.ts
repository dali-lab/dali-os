import { DAY_MS, WEEK_MS, firstWeekdayOnOrAfter, utcDayMs } from "~/lib/lab-weeks.shared";

export type SprintAnchorKind = "Monday" | "Weekday" | "Meeting" | "None";

export type SprintAnchorConfig = {
  anchor: SprintAnchorKind;
  weekday?: number | null;
  meetingDates?: readonly number[];
};

export type SprintTermSpan = { startMs: number; endMs: number };

export type BoardSprint = {
  number: number;
  startsOn: number;
  endsOn: number;
  dueDefault: number;
};

export type TermSprints = SprintTermSpan & {
  id: string;
  runs: boolean;
  sprints: BoardSprint[];
};

export type CurrentSprint = { termId: string; sprint: BoardSprint };

function weekdayBoundaries(term: SprintTermSpan, weekday: number): BoardSprint[] {
  const start = utcDayMs(term.startMs);
  const end = utcDayMs(term.endMs);
  const first = firstWeekdayOnOrAfter(start, weekday);
  const raw: { number: number; startsOn: number; endsOn: number }[] = [];
  if (first > start) raw.push({ number: 0, startsOn: start, endsOn: Math.min(first - DAY_MS, end) });
  for (let s = first, n = 1; s <= end; s += WEEK_MS, n++) {
    raw.push({ number: n, startsOn: s, endsOn: Math.min(s + WEEK_MS - DAY_MS, end) });
  }
  const last = raw[raw.length - 1];
  const previous = raw[raw.length - 2];
  if (last && previous && previous.number >= 1 && last.endsOn - last.startsOn < WEEK_MS - DAY_MS) {
    previous.endsOn = last.endsOn;
    raw.pop();
  }
  return raw.map((s) => ({ ...s, dueDefault: s.endsOn }));
}

function meetingBoundaries(term: SprintTermSpan, meetingDates: readonly number[]): BoardSprint[] {
  const start = utcDayMs(term.startMs);
  const end = utcDayMs(term.endMs);
  if (end < start) return [];
  const days = [...new Set(meetingDates.map(utcDayMs))].filter((d) => d >= start && d <= end).sort((a, b) => a - b);
  if (days.length === 0) return weekdayBoundaries(term, 1);
  const sprints: BoardSprint[] = [];
  let from = start;
  days.forEach((day, i) => {
    sprints.push({ number: i + 1, startsOn: from, endsOn: day, dueDefault: day });
    from = day + DAY_MS;
  });
  if (from <= end) {
    const last = sprints[sprints.length - 1]!;
    if (end - from < WEEK_MS - DAY_MS) last.endsOn = end;
    else sprints.push({ number: sprints.length + 1, startsOn: from, endsOn: end, dueDefault: end });
  }
  return sprints;
}

export function boardSprints(term: SprintTermSpan, config: SprintAnchorConfig): BoardSprint[] {
  switch (config.anchor) {
    case "None":
      return [];
    case "Monday":
      return weekdayBoundaries(term, 1);
    case "Weekday":
      return weekdayBoundaries(term, normalizeWeekday(config.weekday));
    case "Meeting":
      return meetingBoundaries(term, config.meetingDates ?? []);
  }
}

function normalizeWeekday(weekday: number | null | undefined): number {
  return Number.isInteger(weekday) && weekday! >= 0 && weekday! <= 6 ? weekday! : 1;
}

export function sprintContaining(dayMs: number, sprints: readonly BoardSprint[]): BoardSprint | null {
  const day = utcDayMs(dayMs);
  return sprints.find((s) => day >= s.startsOn && day <= s.endsOn) ?? null;
}

export function snapToSprintStart(dayMs: number, sprints: readonly BoardSprint[]): number | null {
  if (sprints.length === 0) return null;
  const day = utcDayMs(dayMs);
  const hit = sprintContaining(day, sprints);
  if (hit) return hit.startsOn;
  return day < sprints[0]!.startsOn ? sprints[0]!.startsOn : sprints[sprints.length - 1]!.startsOn;
}

export function currentSprint(todayMs: number, terms: readonly TermSprints[]): CurrentSprint | null {
  const today = utcDayMs(todayMs);
  const ordered = [...terms].sort((a, b) => a.startMs - b.startMs);
  const inside = ordered.find((t) => today >= utcDayMs(t.startMs) && today <= utcDayMs(t.endMs));
  if (inside) {
    if (!inside.runs) return null;
    const sprint = sprintContaining(today, inside.sprints);
    return sprint ? { termId: inside.id, sprint } : null;
  }
  const next = ordered.find((t) => utcDayMs(t.startMs) > today);
  if (next?.runs && next.sprints.length > 0) {
    const first = next.sprints.find((s) => s.number === 1) ?? next.sprints[0]!;
    return { termId: next.id, sprint: first };
  }
  const past = ordered.filter((t) => t.runs && t.sprints.length > 0 && utcDayMs(t.endMs) < today);
  const lastTerm = past[past.length - 1];
  return lastTerm ? { termId: lastTerm.id, sprint: lastTerm.sprints[lastTerm.sprints.length - 1]! } : null;
}

export function defaultDeadline(sprint: BoardSprint): number {
  return sprint.dueDefault;
}
