import { DAY_MS, WEEK_MS, firstWeekdayOnOrAfter, utcDayMs } from "~/lib/lab-weeks.shared";
import type { SprintAnchorKind } from "~/lib/board-sprints.shared";
import type { FlatSprint } from "./sprints";
import { formatDay, formatRange, formatWeekdayDay, sprintSpanLabel } from "./sprints";
import type { LabMilestone } from "./types";

export type DeadlineContext = {
  anchor: SprintAnchorKind;
  todayMs: number;
  sprint: FlatSprint | null;
  nextSprint: FlatSprint | null;
  milestones: readonly Pick<LabMilestone, "id" | "title" | "startsOn">[];
  termEndMs: number | null;
  sessions?: readonly number[];
  defaultMs?: number | null;
};

export type DeadlineSuggestion = {
  id: "sprint-end" | "next-sprint-end" | "milestone" | "term-end" | "next-session" | "last-session";
  label: string;
  dateMs: number;
  isSprintDefault: boolean;
};

export type DeadlineValue = { dueAt: string | null; dueAtDefault: boolean };

export function toDueAt(dayMs: number): string {
  return new Date(utcDayMs(dayMs)).toISOString();
}

export function deadlineSuggestions(ctx: DeadlineContext): DeadlineSuggestion[] {
  const today = utcDayMs(ctx.todayMs);
  const out: DeadlineSuggestion[] = [];
  const meeting = ctx.anchor === "Meeting";

  const weekEnd = firstWeekdayOnOrAfter(today, 0);
  const thisEnd = ctx.sprint ? ctx.sprint.dueDefault : weekEnd;
  const nextEnd = ctx.nextSprint ? ctx.nextSprint.dueDefault : thisEnd + WEEK_MS;
  const noSprints = ctx.anchor === "None";

  const sessions = [...(ctx.sessions ?? [])].map(utcDayMs).sort((a, b) => a - b);
  const nextSession = sessions.find((d) => d >= today);
  const lastSession = sessions[sessions.length - 1];
  if (nextSession !== undefined) {
    out.push({
      id: "next-session",
      label: "Before next session",
      dateMs: Math.max(today, nextSession - DAY_MS),
      isSprintDefault: false,
    });
  }

  out.push({
    id: "sprint-end",
    label: meeting ? "Next meeting" : noSprints ? "End of this week" : "End of this sprint",
    dateMs: thisEnd,
    isSprintDefault: !noSprints,
  });
  out.push({
    id: "next-sprint-end",
    label: meeting ? "Meeting after next" : noSprints ? "End of next week" : "End of next sprint",
    dateMs: nextEnd,
    isSprintDefault: false,
  });

  const milestone = [...ctx.milestones]
    .sort((a, b) => a.startsOn - b.startsOn)
    .find((m) => m.startsOn - DAY_MS >= today);
  if (milestone) {
    out.push({
      id: "milestone",
      label: `Before ${milestone.title}`,
      dateMs: milestone.startsOn - DAY_MS,
      isSprintDefault: false,
    });
  }
  if (lastSession !== undefined && lastSession + DAY_MS >= today) {
    out.push({ id: "last-session", label: "After the last session", dateMs: lastSession + DAY_MS, isSprintDefault: false });
  }
  if (ctx.termEndMs !== null) {
    out.push({ id: "term-end", label: "End of term", dateMs: utcDayMs(ctx.termEndMs), isSprintDefault: false });
  }

  const seen = new Set<number>();
  return out.filter((s) => {
    if (s.dateMs < today || seen.has(s.dateMs)) return false;
    seen.add(s.dateMs);
    return true;
  });
}

export function suggestionHint(s: DeadlineSuggestion): string {
  return formatDay(s.dateMs);
}

export function deadlineValueFor(dayMs: number, ctx: DeadlineContext): DeadlineValue {
  const day = utcDayMs(dayMs);
  const isDefault =
    (ctx.anchor !== "None" && ctx.sprint !== null && ctx.sprint.dueDefault === day) ||
    (ctx.defaultMs !== undefined && ctx.defaultMs !== null && utcDayMs(ctx.defaultMs) === day);
  return { dueAt: toDueAt(day), dueAtDefault: isDefault };
}

const WEEKDAY_NAMES: Record<string, number> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
};
const MONTH_NAMES: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5,
  jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9,
  nov: 10, november: 10, dec: 11, december: 11,
};

function validDay(y: number, m: number, d: number): number | null {
  const ms = Date.UTC(y, m, d);
  const back = new Date(ms);
  return back.getUTCFullYear() === y && back.getUTCMonth() === m && back.getUTCDate() === d ? ms : null;
}

function upcomingMonthDay(m: number, d: number, today: number): number | null {
  const year = new Date(today).getUTCFullYear();
  const thisYear = validDay(year, m, d);
  if (thisYear !== null && thisYear >= today) return thisYear;
  return validDay(year + 1, m, d);
}

function mondayOf(dayMs: number): number {
  const dow = new Date(dayMs).getUTCDay();
  return dayMs - ((dow + 6) % 7) * DAY_MS;
}

export function parseTypedDate(input: string, todayMs: number): number | null {
  const text = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (!text) return null;
  const today = utcDayMs(todayMs);

  if (text === "today") return today;
  if (text === "tomorrow") return today + DAY_MS;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (iso) return validDay(+iso[1]!, +iso[2]! - 1, +iso[3]!);

  const slash = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(text);
  if (slash) {
    const m = +slash[1]! - 1;
    const d = +slash[2]!;
    if (slash[3]) {
      const y = slash[3].length === 2 ? 2000 + +slash[3] : +slash[3];
      return validDay(y, m, d);
    }
    return upcomingMonthDay(m, d, today);
  }

  const inN = /^in (\d{1,3}) (day|days|week|weeks)$/.exec(text);
  if (inN) return today + +inN[1]! * (inN[2]!.startsWith("week") ? 7 : 1) * DAY_MS;

  if (text === "next week") return mondayOf(today) + WEEK_MS;

  const weekday = /^(next )?([a-z]+)$/.exec(text);
  if (weekday && weekday[2]! in WEEKDAY_NAMES) {
    const target = WEEKDAY_NAMES[weekday[2]!]!;
    if (weekday[1]) {
      const offset = (target + 6) % 7;
      return mondayOf(today) + WEEK_MS + offset * DAY_MS;
    }
    return firstWeekdayOnOrAfter(today, target);
  }

  const named = /^([a-z]+) (\d{1,2})(?:,? (\d{4}))?$/.exec(text) ?? /^(\d{1,2}) ([a-z]+)(?:,? (\d{4}))?$/.exec(text);
  if (named) {
    const [a, b, y] = [named[1]!, named[2]!, named[3]];
    const monthName = a in MONTH_NAMES ? a : b;
    const dayText = a in MONTH_NAMES ? b : a;
    if (monthName in MONTH_NAMES && /^\d{1,2}$/.test(dayText)) {
      const m = MONTH_NAMES[monthName]!;
      return y ? validDay(+y, m, +dayText) : upcomingMonthDay(m, +dayText, today);
    }
  }
  return null;
}

export function formatDueLabel(dueAt: string | null): string {
  return dueAt ? formatDay(new Date(dueAt).getTime()) : "No deadline";
}

export function dueChipLabel(dueAt: string | null): string {
  return dueAt ? `Due ${formatWeekdayDay(new Date(dueAt).getTime())}` : "No deadline";
}

export function educationDefaultMs(sessions: readonly number[], todayMs: number): number {
  const today = utcDayMs(todayMs);
  const next = sessions.map(utcDayMs).sort((a, b) => a - b).find((d) => d >= today);
  return next !== undefined ? Math.max(today, next - DAY_MS) : firstWeekdayOnOrAfter(today, 0);
}

export function nextSessionCaption(dueAt: string | null, sessions: readonly number[], todayMs: number): string | null {
  if (!dueAt) return null;
  const today = utcDayMs(todayMs);
  const next = sessions.map(utcDayMs).sort((a, b) => a - b).find((d) => d >= today);
  if (next === undefined) return null;
  return utcDayMs(new Date(dueAt).getTime()) === Math.max(today, next - DAY_MS) ? "before next session" : null;
}

export type StartSuggestion = {
  id: "today" | "next-sprint" | "after-blocker";
  label: string;
  dateMs: number;
};

export type StartBlocker = { title: string; dueAt: string | null; status: string };

export function startSuggestions(
  ctx: Pick<DeadlineContext, "todayMs" | "nextSprint">,
  blockers: readonly StartBlocker[],
): StartSuggestion[] {
  const today = utcDayMs(ctx.todayMs);
  const out: StartSuggestion[] = [{ id: "today", label: "Today", dateMs: today }];
  if (ctx.nextSprint) {
    out.push({ id: "next-sprint", label: "Start of next sprint", dateMs: utcDayMs(ctx.nextSprint.startsOn) });
  }
  const waiting = blockers
    .filter((b) => b.status !== "Done" && b.status !== "Cancelled" && b.dueAt !== null)
    .sort((a, b) => Date.parse(b.dueAt!) - Date.parse(a.dueAt!))[0];
  if (waiting) {
    out.push({
      id: "after-blocker",
      label: `After "${waiting.title}" is done`,
      dateMs: utcDayMs(Date.parse(waiting.dueAt!)) + DAY_MS,
    });
  }
  const seen = new Set<number>();
  return out.filter((s) => {
    if (s.dateMs < today || seen.has(s.dateMs)) return false;
    seen.add(s.dateMs);
    return true;
  });
}

export type EpicSpanOption = {
  id: "this-sprint" | "next-two" | "milestone" | "rest-of-term";
  label: string;
  hint: string;
  startMs: number;
  endMs: number;
};

type SpanSprint = Pick<FlatSprint, "number" | "startsOn" | "endsOn" | "termId" | "termCode">;

export function spanHint(startMs: number, endMs: number, sprints: readonly SpanSprint[]): string {
  return `${sprintSpanLabel(startMs, endMs, sprints)} · ${formatRange(startMs, endMs)}`;
}

export function epicSpanOptions(
  sprints: readonly SpanSprint[],
  milestones: readonly Pick<LabMilestone, "title" | "startsOn">[],
  todayMs: number,
): EpicSpanOption[] {
  const today = utcDayMs(todayMs);
  const at = sprints.findIndex((s) => today >= s.startsOn && today <= s.endsOn);
  const from = at >= 0 ? at : sprints.findIndex((s) => s.startsOn > today);
  if (from < 0) return [];
  const here = sprints[from]!;
  const make = (id: EpicSpanOption["id"], label: string, last: SpanSprint): EpicSpanOption => ({
    id,
    label,
    hint: spanHint(here.startsOn, last.endsOn, sprints),
    startMs: here.startsOn,
    endMs: last.endsOn,
  });

  const out: EpicSpanOption[] = [make("this-sprint", "This sprint", here)];
  const next = sprints[from + 1];
  if (next) out.push(make("next-two", "Next 2 sprints", next));

  const milestone = [...milestones].sort((a, b) => a.startsOn - b.startsOn).find((m) => m.startsOn > today);
  if (milestone) {
    const before = milestone.startsOn - DAY_MS;
    const last = [...sprints.slice(from)].reverse().find((s) => s.startsOn <= before);
    if (last) out.push(make("milestone", `Until ${milestone.title}`, last));
  }

  const termLast = [...sprints].reverse().find((s) => s.termId === here.termId);
  if (termLast) out.push(make("rest-of-term", "Rest of term", termLast));

  const seen = new Set<string>();
  return out.filter((o) => {
    const key = `${o.startMs}-${o.endMs}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
