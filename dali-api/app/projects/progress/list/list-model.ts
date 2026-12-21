import { DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";
import { TASK_STATUSES, isTaskFinished, type TaskBoardOptions, type TaskStatus } from "~/projects/lib/task-board";
import { DEFAULT_HIDDEN_WHEN_OFF } from "~/projects/lib/board-policy";
import { lastEmailSortValue } from "~/alumni/lib/outreach-model";
import { listColumns, type DisplayPrefs, type ListColumn } from "../state";
import type { FlatSprint } from "../sprints";
import type { BoardKind, ProgressTask } from "../types";

export type ListSortKey = "task" | ListColumn;
export type ListSortDir = "asc" | "desc";
export type ListSort = { key: ListSortKey; dir: ListSortDir };

export const DEFAULT_LIST_SORT: ListSort = { key: "deadline", dir: "asc" };

export function defaultListSort(kind: BoardKind): ListSort {
  return kind === "AlumniOutreach" ? { key: "lastEmail", dir: "asc" } : DEFAULT_LIST_SORT;
}

export function nextListSort(current: ListSort, key: ListSortKey): ListSort {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: key === "moved" ? "desc" : "asc" };
}

export type ListLookups = {
  stories: Map<string, string>;
  epics: Map<string, string>;
  archivedStories: Set<string>;
  archivedEpics: Set<string>;
  offerings: Map<string, string>;
  sprintNumbers: Map<number, number>;
  alumNames: Map<string, string>;
};

export function buildListLookups(
  options: Pick<TaskBoardOptions, "stories" | "epics"> & { offerings?: { id: string; name: string }[] },
  sprints: readonly Pick<FlatSprint, "startsOn" | "number">[],
  alumNames: Map<string, string> = new Map(),
): ListLookups {
  return {
    stories: new Map(options.stories.map((s) => [s.id, s.title])),
    epics: new Map(options.epics.map((e) => [e.id, e.title])),
    archivedStories: new Set(options.stories.filter((s) => s.archived).map((s) => s.id)),
    archivedEpics: new Set(options.epics.filter((e) => e.archived).map((e) => e.id)),
    offerings: new Map((options.offerings ?? []).map((o) => [o.id, o.name])),
    sprintNumbers: new Map(sprints.map((s) => [s.startsOn, s.number])),
    alumNames,
  };
}

export function visibleListColumns(kind: BoardKind, prefs: Pick<DisplayPrefs, "columns">): ListColumn[] {
  return listColumns(kind).filter((c) => prefs.columns[c] ?? true);
}

export function scopeListTasks(
  tasks: readonly ProgressTask[],
  selectedSprintStart: number | null,
  showDone: boolean,
  hiddenWhenOff: readonly TaskStatus[] = DEFAULT_HIDDEN_WHEN_OFF,
): ProgressTask[] {
  return tasks.filter((t) => {
    if (!showDone && hiddenWhenOff.includes(t.status)) return false;
    if (selectedSprintStart !== null && t.sprintStartsOn !== selectedSprintStart) return false;
    return true;
  });
}

function sortValue(t: ProgressTask, key: ListSortKey, lookups: ListLookups): string | number | null {
  switch (key) {
    case "task":
      return t.title.toLowerCase();
    case "story":
      return t.storyId ? (lookups.stories.get(t.storyId) ?? "").toLowerCase() || null : null;
    case "epic":
      return t.epicId ? (lookups.epics.get(t.epicId) ?? "").toLowerCase() || null : null;
    case "offering":
      return t.offeringId ? (lookups.offerings.get(t.offeringId) ?? "").toLowerCase() || null : null;
    case "status":
      return TASK_STATUSES.indexOf(t.status);
    case "sprint":
      return t.sprintStartsOn;
    case "deadline":
      return t.dueAt ? new Date(t.dueAt).getTime() : null;
    case "owner":
      return t.assignees[0]?.name.toLowerCase() ?? null;
    case "moved":
      return t.carryCount;
    case "alum":
      return t.outreach?.alumId ? (lookups.alumNames.get(t.outreach.alumId) ?? t.title).toLowerCase() : null;
    case "initiative":
      return t.epicId ? (lookups.epics.get(t.epicId) ?? "").toLowerCase() || null : null;
    case "role":
      return t.storyId ? (lookups.stories.get(t.storyId) ?? "").toLowerCase() || null : null;
    case "lastEmail":
      return lastEmailSortValue(t);
    default:
      return null;
  }
}

export function sortListTasks(tasks: readonly ProgressTask[], sort: ListSort, lookups: ListLookups): ProgressTask[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...tasks].sort((a, b) => {
    const av = sortValue(a, sort.key, lookups);
    const bv = sortValue(b, sort.key, lookups);
    if (av === null && bv !== null) return 1;
    if (bv === null && av !== null) return -1;
    if (av !== null && bv !== null && av !== bv) return (av < bv ? -1 : 1) * sign;
    return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  });
}

export type DeadlineTone = "overdue" | "soon" | null;

export function deadlineTone(task: Pick<ProgressTask, "dueAt" | "status">, todayMs: number): DeadlineTone {
  if (!task.dueAt || isTaskFinished(task)) return null;
  const diff = utcDayMs(new Date(task.dueAt).getTime()) - utcDayMs(todayMs);
  if (diff < 0) return "overdue";
  return diff <= 2 * DAY_MS ? "soon" : null;
}
