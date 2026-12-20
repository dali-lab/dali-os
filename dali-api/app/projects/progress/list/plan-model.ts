import { shortName } from "~/components/meeting/attendance/attendance-copy";
import type { BoardEpic, BoardStory, TaskStatus } from "~/projects/lib/task-board";
import type { FlatSprint } from "../sprints";
import type { ProgressRollup, ProgressTask } from "../types";

export type PlanTask = Pick<ProgressTask, "id" | "status" | "epicId" | "storyId" | "sprintStartsOn" | "assignees">;

export type PlanOwner = { label: string; derived: boolean } | null;

export type PlanCounts = { done: number; total: number };

export type PlanStoryRow = {
  id: string;
  title: string;
  priority: BoardStory["priority"] | null;
  status: TaskStatus | null;
  sprints: string | null;
  tasks: PlanCounts;
  owner: PlanOwner;
};

export type PlanEpicRow = {
  id: string;
  title: string;
  status: TaskStatus | null;
  sprints: string | null;
  tasks: PlanCounts;
  collapsed: boolean;
  stories: PlanStoryRow[];
  loose: PlanCounts;
};

export const NO_OWNER = "No owner";

export function countTasks(tasks: readonly Pick<PlanTask, "status">[]): PlanCounts {
  const live = tasks.filter((t) => t.status !== "Cancelled");
  return { done: live.filter((t) => t.status === "Done").length, total: live.length };
}

export function sprintRange(tasks: readonly Pick<PlanTask, "sprintStartsOn">[], sprints: readonly FlatSprint[]): string | null {
  const starts = tasks.flatMap((t) => (t.sprintStartsOn === null ? [] : [t.sprintStartsOn]));
  if (starts.length === 0) return null;
  const first = sprints.find((s) => s.startsOn === Math.min(...starts));
  const last = sprints.find((s) => s.startsOn === Math.max(...starts));
  if (!first || !last) return null;
  return first.startsOn === last.startsOn ? String(first.number) : `${first.number} – ${last.number}`;
}

export function storyOwner(story: Pick<BoardStory, "owner">, tasks: readonly Pick<PlanTask, "assignees">[]): PlanOwner {
  if (story.owner) return { label: shortName(story.owner.name), derived: false };
  const seen = new Map<string, string>();
  for (const t of tasks) for (const a of t.assignees) if (!seen.has(a.id)) seen.set(a.id, shortName(a.name));
  return seen.size > 0 ? { label: [...seen.values()].join(", "), derived: true } : null;
}

export function collapsedByDefault(status: TaskStatus | null): boolean {
  return status === "Done" || status === "Backlog";
}

export function buildPlanRows(input: {
  epics: readonly BoardEpic[];
  stories: readonly BoardStory[];
  tasks: readonly PlanTask[];
  rollups: { stories: Record<string, ProgressRollup>; epics: Record<string, ProgressRollup> };
  sprints: readonly FlatSprint[];
  collapsed: Record<string, boolean>;
  filtered?: boolean;
}): PlanEpicRow[] {
  const { epics, stories, tasks, rollups, sprints, collapsed, filtered = false } = input;
  const tasksByStory = new Map<string, PlanTask[]>();
  for (const t of tasks) {
    if (!t.storyId) continue;
    const list = tasksByStory.get(t.storyId) ?? [];
    list.push(t);
    tasksByStory.set(t.storyId, list);
  }
  return epics
    .filter((e) => !e.archived)
    .flatMap((e) => {
      const own = stories.filter(
        (s) => s.epicId === e.id && !s.archived && (!filtered || tasksByStory.has(s.id)),
      );
      const storyIds = new Set(stories.filter((s) => s.epicId === e.id).map((s) => s.id));
      const epicTasks = tasks.filter((t) => t.epicId === e.id || (t.storyId !== null && storyIds.has(t.storyId)));
      if (filtered && epicTasks.length === 0) return [];
      const status = rollups.epics[e.id]?.effective ?? null;
      const row: PlanEpicRow = {
        id: e.id,
        title: e.title,
        status,
        sprints: sprintRange(epicTasks, sprints),
        tasks: countTasks(epicTasks),
        collapsed: collapsed[e.id] ?? collapsedByDefault(status),
        stories: own.map((s) => {
          const st = tasksByStory.get(s.id) ?? [];
          return {
            id: s.id,
            title: s.title,
            priority: s.priority ?? null,
            status: rollups.stories[s.id]?.effective ?? null,
            sprints: sprintRange(st, sprints),
            tasks: countTasks(st),
            owner: storyOwner(s, st),
          };
        }),
        loose: countTasks(epicTasks.filter((t) => t.storyId === null)),
      };
      return [row];
    });
}
