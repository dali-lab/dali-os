import type { BoardKind, ProgressTask } from "./types";
import type { FlatSprint } from "./sprints";
import { DAY_MS, firstWeekdayOnOrAfter, utcDayMs } from "~/lib/lab-weeks.shared";
import { isTaskFinished } from "~/projects/lib/task-board";
import { boardPolicy, type PolicyGroup, type PolicyListColumn } from "~/projects/lib/board-policy";

export const PARAMS = {
  view: "view",
  sprint: "sprint",
  group: "group",
  owner: "owner",
  story: "story",
  epic: "epic",
  offering: "offering",
  initiative: "initiative",
  query: "q",
  overdue: "overdue",
  due: "due",
  side: "side",
  taskAlias: "task",
} as const;

export type ProgressView = "board" | "list" | "timeline";

export function availableViews(kind: BoardKind): ProgressView[] {
  return [...boardPolicy(kind).views];
}

export function parseView(value: string | null | undefined, kind: BoardKind): ProgressView {
  const views = availableViews(kind);
  return views.find((v) => v === value) ?? "board";
}

export const SPRINT_ALL = "all";

export function isAllSprintsParam(value: string | null | undefined): boolean {
  return value === SPRINT_ALL;
}

export function allSprintsAvailable(view: ProgressView): boolean {
  return view === "list";
}

export function parseSprintParam(value: string | null | undefined): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

export function formatSprintParam(ms: number): string {
  return new Date(utcDayMs(ms)).toISOString().slice(0, 10);
}

export function resolveSelectedSprint(
  paramMs: number | null,
  sprints: readonly FlatSprint[],
  currentStart: number | null,
): FlatSprint | null {
  const byParam = paramMs === null ? null : sprints.find((s) => s.startsOn === paramMs);
  if (byParam) return byParam;
  const current = currentStart === null ? null : sprints.find((s) => s.startsOn === currentStart);
  return current ?? sprints[sprints.length - 1] ?? null;
}

export type GroupBy = PolicyGroup;

export const GROUP_LABELS: Record<GroupBy, string> = {
  status: "Status",
  story: "Story",
  owner: "Owner",
  offering: "Offering",
  initiative: "Initiative",
};

export function groupOptions(kind: BoardKind): GroupBy[] {
  return [...boardPolicy(kind).display.groupBy];
}

export function parseGroup(value: string | null | undefined, kind: BoardKind): GroupBy | null {
  return groupOptions(kind).find((g) => g === value) ?? null;
}

export const NO_STORY = "none";

export type BoardFilters = {
  owners: string[];
  story: string | null;
  epic: string | null;
  offering: string | null;
  initiative: string | null;
  query: string;
  overdue: boolean;
};

export const NO_FILTERS: BoardFilters = { owners: [], story: null, epic: null, offering: null, initiative: null, query: "", overdue: false };

export type FilterField = "owner" | "story" | "epic" | "offering" | "initiative" | "query" | "overdue";

export function filterFields(kind: BoardKind): FilterField[] {
  switch (kind) {
    case "CoreBoard":
      return ["owner", "overdue"];
    case "EducationBoard":
      return ["owner", "offering", "overdue"];
    case "AlumniOutreach":
      return ["owner", "initiative", "query"];
    default:
      return ["owner", "epic", "story", "overdue"];
  }
}

export function parseFilters(params: URLSearchParams, kind: BoardKind): BoardFilters {
  const fields = filterFields(kind);
  const has = (f: FilterField) => fields.includes(f);
  return {
    owners: has("owner") ? (params.get(PARAMS.owner) ?? "").split(",").filter(Boolean) : [],
    story: has("story") ? params.get(PARAMS.story) || null : null,
    epic: has("epic") ? params.get(PARAMS.epic) || null : null,
    offering: has("offering") ? params.get(PARAMS.offering) || null : null,
    initiative: has("initiative") ? params.get(PARAMS.initiative) || null : null,
    query: has("query") ? (params.get(PARAMS.query) ?? "").trim() : "",
    overdue: has("overdue") && params.get(PARAMS.overdue) === "1",
  };
}

export function applyFiltersToParams(params: URLSearchParams, next: BoardFilters): void {
  const set = (key: string, value: string | null) => {
    if (value) params.set(key, value);
    else params.delete(key);
  };
  set(PARAMS.owner, next.owners.length ? next.owners.join(",") : null);
  set(PARAMS.story, next.story);
  set(PARAMS.epic, next.epic);
  set(PARAMS.offering, next.offering);
  set(PARAMS.initiative, next.initiative);
  set(PARAMS.query, next.query.trim() || null);
  set(PARAMS.overdue, next.overdue ? "1" : null);
}

export function hasActiveFilters(filters: BoardFilters): boolean {
  return activeFilterCount(filters) > 0 || filters.initiative !== null || filters.query !== "";
}

export function activeFilterCount(filters: BoardFilters): number {
  return (filters.owners.length ? 1 : 0) + (filters.story ? 1 : 0) + (filters.epic ? 1 : 0) + (filters.offering ? 1 : 0) + (filters.overdue ? 1 : 0);
}

export function isOverdue(task: Pick<ProgressTask, "dueAt" | "status">, todayMs: number): boolean {
  if (!task.dueAt || isTaskFinished(task)) return false;
  return utcDayMs(new Date(task.dueAt).getTime()) < utcDayMs(todayMs);
}

export function applyFilters(tasks: readonly ProgressTask[], filters: BoardFilters, todayMs: number): ProgressTask[] {
  return tasks.filter((t) => {
    if (filters.owners.length && !t.assignees.some((a) => filters.owners.includes(a.id))) return false;
    if (filters.story === NO_STORY ? t.storyId !== null : filters.story && t.storyId !== filters.story) return false;
    if (filters.epic && t.epicId !== filters.epic) return false;
    if (filters.offering && t.offeringId !== filters.offering) return false;
    if (filters.initiative && t.epicId !== filters.initiative) return false;
    if (filters.query && !t.title.toLowerCase().includes(filters.query.toLowerCase())) return false;
    if (filters.overdue && !isOverdue(t, todayMs)) return false;
    return true;
  });
}

export type DueFilter = "week" | "two-weeks" | "all";

export const DUE_OPTIONS: { value: DueFilter; label: string }[] = [
  { value: "week", label: "This week and overdue" },
  { value: "two-weeks", label: "Next two weeks" },
  { value: "all", label: "All open" },
];

export const DEFAULT_DUE: DueFilter = "week";

export function usesDueFilter(kind: BoardKind): boolean {
  return kind === "EducationBoard";
}

export function parseDue(value: string | null | undefined): DueFilter {
  return DUE_OPTIONS.find((o) => o.value === value)?.value ?? DEFAULT_DUE;
}

export function applyDueToParams(params: URLSearchParams, due: DueFilter): void {
  if (due === DEFAULT_DUE) params.delete(PARAMS.due);
  else params.set(PARAMS.due, due);
}

export function applyDue<T extends Pick<ProgressTask, "dueAt" | "status">>(
  tasks: readonly T[],
  due: DueFilter,
  todayMs: number,
): T[] {
  const today = utcDayMs(todayMs);
  const weekEnd = firstWeekdayOnOrAfter(today, 0);
  return tasks.filter((t) => {
    if (due === "all") return !isTaskFinished(t);
    if (!t.dueAt) return true;
    const day = utcDayMs(new Date(t.dueAt).getTime());
    if (due === "week") return day <= weekEnd;
    return day >= today && day <= today + 14 * DAY_MS;
  });
}

export type SideKind = "task" | "story" | "epic";
export type SidePanelState = { type: SideKind; id: string } | null;

const SIDE_KINDS: readonly SideKind[] = ["task", "story", "epic"];

export function parseSide(params: URLSearchParams): SidePanelState {
  const raw = params.get(PARAMS.side);
  if (raw) {
    const at = raw.indexOf(":");
    const type = raw.slice(0, at) as SideKind;
    const id = raw.slice(at + 1);
    if (at > 0 && SIDE_KINDS.includes(type) && /^[\w-]+$/.test(id)) return { type, id };
  }
  const alias = params.get(PARAMS.taskAlias);
  if (alias && /^[\w-]+$/.test(alias)) return { type: "task", id: alias };
  return null;
}

export function formatSide(panel: NonNullable<SidePanelState>): string {
  return `${panel.type}:${panel.id}`;
}

export function applySideToParams(params: URLSearchParams, panel: SidePanelState): void {
  params.delete(PARAMS.taskAlias);
  if (panel) params.set(PARAMS.side, formatSide(panel));
  else params.delete(PARAMS.side);
}

export type CardFields = {
  parent: boolean;
  owner: boolean;
  deadline: boolean;
  carry: boolean;
  status: boolean;
  email: boolean;
};

export type ListColumn = PolicyListColumn;

export const LIST_COLUMN_LABELS: Record<ListColumn, string> = {
  story: "Story",
  epic: "Epic",
  offering: "Offering",
  status: "Status",
  sprint: "Sprint",
  deadline: "Deadline",
  owner: "Owner",
  moved: "Moved count",
  alum: "Alum",
  initiative: "Initiative",
  role: "Role",
  lastEmail: "Last email",
};

export function listColumns(kind: BoardKind): ListColumn[] {
  return [...boardPolicy(kind).display.listColumns];
}

export type ListMode = "tasks" | "plan";

export const LIST_MODE_LABELS: Record<ListMode, string> = { tasks: "Tasks", plan: "Plan" };

export function listModes(kind: BoardKind, epicFlag: boolean): ListMode[] {
  return epicFlag && boardPolicy(kind).epicManagement ? ["tasks", "plan"] : ["tasks"];
}

export function effectiveListMode(stored: ListMode, kind: BoardKind, epicFlag: boolean): ListMode {
  return listModes(kind, epicFlag).includes(stored) ? stored : "tasks";
}

export type DisplayPrefs = {
  group: GroupBy;
  cardFields: CardFields;
  showEmptyGroups: boolean;
  showDone: boolean;
  columns: Partial<Record<ListColumn, boolean>>;
  listMode: ListMode;
  collapsedEpics: Record<string, boolean>;
  showArchived: boolean;
};

export function defaultDisplayPrefs(kind: BoardKind): DisplayPrefs {
  const columns: Partial<Record<ListColumn, boolean>> = {};
  for (const c of listColumns(kind)) columns[c] = c !== "epic";
  return {
    group: "status",
    cardFields: { parent: true, owner: true, deadline: true, carry: true, status: true, email: true },
    showEmptyGroups: false,
    showDone: true,
    columns,
    listMode: "tasks",
    collapsedEpics: {},
    showArchived: false,
  };
}

function sanitizeCollapsed(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, boolean> = {};
  for (const [id, v] of Object.entries(raw)) if (typeof v === "boolean" && /^[\w-]+$/.test(id)) out[id] = v;
  return out;
}

export function sanitizeDisplayPrefs(raw: unknown, kind: BoardKind): DisplayPrefs {
  const base = defaultDisplayPrefs(kind);
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  const cf = (r.cardFields && typeof r.cardFields === "object" ? r.cardFields : {}) as Record<string, unknown>;
  const cols = (r.columns && typeof r.columns === "object" ? r.columns : {}) as Record<string, unknown>;
  const columns = { ...base.columns };
  for (const c of listColumns(kind)) columns[c] = bool(cols[c], base.columns[c] ?? true);
  return {
    group: parseGroup(typeof r.group === "string" ? r.group : null, kind) ?? base.group,
    cardFields: {
      parent: bool(cf.parent, true),
      owner: bool(cf.owner, true),
      deadline: bool(cf.deadline, true),
      carry: bool(cf.carry, true),
      status: bool(cf.status, true),
      email: bool(cf.email, true),
    },
    showEmptyGroups: bool(r.showEmptyGroups, base.showEmptyGroups),
    showDone: bool(r.showDone, base.showDone),
    columns,
    listMode: r.listMode === "plan" ? "plan" : "tasks",
    collapsedEpics: sanitizeCollapsed(r.collapsedEpics),
    showArchived: bool(r.showArchived, base.showArchived),
  };
}

export const DISPLAY_STORAGE_PREFIX = "dali.progress.display.";

export function displayStorageKey(boardId: string): string {
  return `${DISPLAY_STORAGE_PREFIX}${boardId}`;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function browserStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredDisplayPrefs(
  boardId: string,
  kind: BoardKind,
  storage: StorageLike | null = browserStorage(),
): DisplayPrefs {
  try {
    const raw = storage?.getItem(displayStorageKey(boardId));
    return sanitizeDisplayPrefs(raw ? JSON.parse(raw) : null, kind);
  } catch {
    return defaultDisplayPrefs(kind);
  }
}

export function writeStoredDisplayPrefs(
  boardId: string,
  prefs: DisplayPrefs,
  storage: StorageLike | null = browserStorage(),
): void {
  try {
    storage?.setItem(displayStorageKey(boardId), JSON.stringify(prefs));
  } catch {
    // Storage can be blocked or full; the setting just doesn't persist.
  }
}

export function resolveDisplayPrefs(stored: DisplayPrefs, params: URLSearchParams, kind: BoardKind): DisplayPrefs {
  const group = parseGroup(params.get(PARAMS.group), kind);
  return group ? { ...stored, group } : stored;
}
