import type { TaskStatus } from "~/projects/lib/task-board";
import { TASK_STATUS_LABELS } from "~/projects/lib/task-board";
import { DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";
import { termLabWeeks } from "~/projects/lib/timeline-days";
import { formatDay, formatRange, type FlatSprint } from "../sprints";
import type { ProgressRollup, ProgressTask } from "../types";

export const STORY_TEMPLATE = "As a \nI want to \nso that ";

export const PRIORITY_LABELS = { Must: "Must", Should: "Should", Could: "Could", Wont: "Won't" } as const;
export type StoryPriority = keyof typeof PRIORITY_LABELS;
export const STORY_PRIORITIES = Object.keys(PRIORITY_LABELS) as StoryPriority[];

export function taskProgress(tasks: readonly Pick<ProgressTask, "status">[]): { done: number; total: number; label: string } {
  const live = tasks.filter((t) => t.status !== "Cancelled");
  const done = live.filter((t) => t.status === "Done").length;
  const total = live.length;
  return { done, total, label: `${done} of ${total} ${total === 1 ? "task" : "tasks"} done` };
}

export function sprintSpan(
  tasks: readonly Pick<ProgressTask, "sprintStartsOn">[],
  sprints: readonly FlatSprint[],
): string | null {
  const starts = tasks.flatMap((t) => (t.sprintStartsOn === null ? [] : [t.sprintStartsOn]));
  if (starts.length === 0) return null;
  const first = sprints.find((s) => s.startsOn === Math.min(...starts));
  const last = sprints.find((s) => s.startsOn === Math.max(...starts));
  if (!first || !last) return null;
  if (first.startsOn === last.startsOn) return `Sprint ${first.number}`;
  return `Sprint ${first.number} to ${last.number}`;
}

export function sprintDates(sprint: FlatSprint | undefined): string {
  return sprint ? formatRange(sprint.startsOn, sprint.endsOn) : "";
}

export function statusCaption(rollup: ProgressRollup | undefined): string {
  if (!rollup) return "From its tasks.";
  return rollup.override ? "Set by hand." : "From its tasks.";
}

export function overrideOptions(): { value: TaskStatus; label: string }[] {
  return (Object.keys(TASK_STATUS_LABELS) as TaskStatus[]).map((value) => ({ value, label: TASK_STATUS_LABELS[value] }));
}

export function notesToSave(draft: string, saved: string | null): string | null | undefined {
  const next = draft.trim() || null;
  return next === ((saved ?? "").trim() || null) ? undefined : next;
}

export const PRIORITY_CHIPS: Record<StoryPriority, string> = {
  Must: "Must have",
  Should: "Should have",
  Could: "Could have",
  Wont: "Won't have",
};

export type WeekTerm = { code: string; startsAt: string; endsAt: string };
type Week = { week: number | null; termCode: string | null; startMs: number; endMs: number };

export function weekAround(dayMs: number, terms: readonly WeekTerm[]): Week {
  const day = utcDayMs(dayMs);
  for (const t of terms) {
    const w = termLabWeeks(t).find((x) => day >= x.startMs && day <= x.endMs);
    if (w) return { week: w.week, termCode: t.code, startMs: w.startMs, endMs: w.endMs };
  }
  const startMs = day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS;
  return { week: null, termCode: null, startMs, endMs: startMs + 6 * DAY_MS };
}

export type WeekSpan = { startMs: number; endMs: number };

export function snapEpicSpan(
  edge: "start" | "end",
  dayMs: number,
  current: WeekSpan | null,
  terms: readonly WeekTerm[],
): WeekSpan {
  const w = weekAround(dayMs, terms);
  if (edge === "start") return { startMs: w.startMs, endMs: current && current.endMs >= w.startMs ? current.endMs : w.endMs };
  return { startMs: current && current.startMs <= w.endMs ? current.startMs : w.startMs, endMs: w.endMs };
}

export function epicSprintLabel(startsAt: string | null, endsAt: string | null, terms: readonly WeekTerm[]): string | null {
  if (!startsAt || !endsAt) return null;
  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  const a = weekAround(startMs, terms);
  const b = weekAround(endMs, terms);
  if (a.week === null || b.week === null) return formatRange(utcDayMs(startMs), utcDayMs(endMs));
  if (a.termCode !== b.termCode) return `${a.termCode} sprint ${a.week} – ${b.termCode} sprint ${b.week}`;
  if (a.week === b.week) return `Sprint ${a.week}`;
  return `Sprints ${a.week} – ${b.week}`;
}

export function dayToMs(day: string): number {
  return Date.parse(`${day}T00:00:00.000Z`);
}

export type ArchivedBy = { id: string; name: string } | null;

export function archivedNote(archivedAt: string, archivedBy?: ArchivedBy): string {
  const day = formatDay(Date.parse(archivedAt));
  const first = archivedBy?.name.trim().split(/\s+/)[0];
  const lead = first ? `${first} archived it ${day}.` : `It was archived ${day}.`;
  return `${lead} It's hidden from views until restored.`;
}
