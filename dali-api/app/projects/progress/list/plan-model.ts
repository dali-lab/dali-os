import { shortName } from "~/components/meeting/attendance/attendance-copy";
import type { BoardEpic, BoardStory, TaskStatus } from "~/projects/lib/task-board";
import { sprintSpanLabel, type FlatSprint } from "../sprints";
import type { DependencyIndex } from "~/projects/lib/blocked";
import { matchesDependencies, type DependencyFilter } from "../state";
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
  archived: boolean;
};

export type PlanEpicRow = {
  id: string;
  title: string;
  status: TaskStatus | null;
  sprints: string | null;
  tasks: PlanCounts;
  owner: PlanOwner;
  archived: boolean;
  collapsed: boolean;
  stories: PlanStoryRow[];
  loose: PlanCounts & { listed: number };
};

export const NO_OWNER = "No owner";

export function countTasks(tasks: readonly Pick<PlanTask, "status">[]): PlanCounts {
  const live = tasks.filter((t) => t.status !== "Cancelled");
  return { done: live.filter((t) => t.status === "Done").length, total: live.length };
}

export function sprintRange(tasks: readonly Pick<PlanTask, "sprintStartsOn">[], sprints: readonly FlatSprint[]): string | null {
  const starts = tasks.flatMap((t) => (t.sprintStartsOn === null ? [] : [t.sprintStartsOn]));
  if (starts.length === 0) return null;
  const first = Math.min(...starts);
  const lastStart = Math.max(...starts);
  const last = sprints.find((s) => s.startsOn === lastStart);
  return sprintSpanLabel(first, last?.endsOn ?? lastStart, sprints);
}

function dateMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

export function epicSprints(
  epic: Pick<BoardEpic, "startsAt" | "endsAt">,
  tasks: readonly Pick<PlanTask, "sprintStartsOn">[],
  sprints: readonly FlatSprint[],
): string | null {
  const startMs = dateMs(epic.startsAt);
  const endMs = dateMs(epic.endsAt);
  if (startMs === null && endMs === null) return sprintRange(tasks, sprints);
  return sprintSpanLabel(startMs, endMs, sprints);
}

export function epicOwner(epic: Pick<BoardEpic, "owner">): PlanOwner {
  return epic.owner ? { label: shortName(epic.owner.name), derived: false } : null;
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
  showArchived?: boolean;
}): PlanEpicRow[] {
  const { epics, stories, tasks, rollups, sprints, collapsed, filtered = false, showArchived = false } = input;
  const tasksByStory = new Map<string, PlanTask[]>();
  for (const t of tasks) {
    if (!t.storyId) continue;
    const list = tasksByStory.get(t.storyId) ?? [];
    list.push(t);
    tasksByStory.set(t.storyId, list);
  }
  return epics
    .filter((e) => showArchived || !e.archived)
    .flatMap((e) => {
      const mine = stories.filter((s) => s.epicId === e.id);
      const liveIds = new Set(mine.filter((s) => !s.archived).map((s) => s.id));
      const epicTasks = tasks.filter((t) => (t.storyId ? liveIds.has(t.storyId) : t.epicId === e.id));
      const shown = mine.filter(
        (s) => (showArchived || !s.archived) && (!filtered || tasksByStory.has(s.id)),
      );
      if (filtered && epicTasks.length === 0 && shown.length === 0) return [];
      const status = rollups.epics[e.id]?.effective ?? null;
      const loose = epicTasks.filter((t) => t.storyId === null);
      const row: PlanEpicRow = {
        id: e.id,
        title: e.title,
        status,
        sprints: epicSprints(e, epicTasks, sprints),
        tasks: countTasks(epicTasks),
        owner: epicOwner(e),
        archived: !!e.archived,
        collapsed: collapsed[e.id] ?? collapsedByDefault(status),
        stories: shown.map((s) => {
          const st = tasksByStory.get(s.id) ?? [];
          return {
            id: s.id,
            title: s.title,
            priority: s.priority ?? null,
            status: rollups.stories[s.id]?.effective ?? null,
            sprints: sprintRange(st, sprints),
            tasks: countTasks(st),
            owner: storyOwner(s, st),
            archived: !!s.archived,
          };
        }),
        loose: { ...countTasks(loose), listed: loose.length },
      };
      return [row];
    });
}

export function filterPlanRowsByDependencies(
  rows: readonly PlanEpicRow[],
  filter: DependencyFilter | null,
  index: DependencyIndex,
): PlanEpicRow[] {
  if (!filter) return [...rows];
  return rows.flatMap((epic) => {
    const epicMatches = matchesDependencies(epic.id, filter, index);
    const stories = epicMatches ? epic.stories : epic.stories.filter((s) => matchesDependencies(s.id, filter, index));
    if (!epicMatches && stories.length === 0) return [];
    return [{ ...epic, stories, loose: { ...epic.loose, listed: 0 } }];
  });
}
