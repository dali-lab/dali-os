import type { TaskStatus } from "~/projects/lib/task-board";
import { TASK_STATUS_LABELS } from "~/projects/lib/task-board";
import { easternToday } from "~/lib/lab-weeks.shared";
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

export function previousFields<T extends object>(detail: T, local: Partial<T>): Partial<T> {
  return Object.fromEntries(Object.keys(local).map((k) => [k, detail[k as keyof T]])) as Partial<T>;
}

export function dayToMs(day: string): number {
  return Date.parse(`${day}T00:00:00.000Z`);
}

export type ArchivedBy = { id: string; name: string } | null;

export function archivedNote(archivedAt: string, archivedBy?: ArchivedBy): string {
  const day = formatDay(easternToday(new Date(archivedAt)));
  const first = archivedBy?.name.trim().split(/\s+/)[0];
  const lead = first ? `${first} archived it ${day}.` : `It was archived ${day}.`;
  return `${lead} It's hidden from views until restored.`;
}
