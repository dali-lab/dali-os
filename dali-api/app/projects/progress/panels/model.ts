import type { TaskStatus } from "~/projects/lib/task-board";
import { TASK_STATUS_LABELS } from "~/projects/lib/task-board";
import { formatRange, type FlatSprint } from "../sprints";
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

export function seededNotes(notes: string | null): string {
  return notes && notes.trim() ? notes : STORY_TEMPLATE;
}

export function notesToSave(draft: string, saved: string | null): string | null | undefined {
  const next = draft.trim() === STORY_TEMPLATE.trim() ? null : draft.trim() || null;
  return next === ((saved ?? "").trim() || null) ? undefined : next;
}
