import type { BoardKind, ProgressTask } from "./types";
import type { FlatSprint } from "./sprints";
import { DAY_MS, firstWeekdayOnOrAfter, utcDayMs } from "~/lib/lab-weeks.shared";
import { boardBasePath } from "~/lib/task-href";
import { isTaskFinished } from "~/projects/lib/task-board";
import { isBlocked, isBlocking, type DependencyIndex } from "~/projects/lib/blocked";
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
  dependencies: "deps",
  attention: "attn",
  due: "due",
  side: "side",
  taskAlias: "task",
} as const;

export type ProgressView = "board" | "list" | "timeline" | "outline";
export type ProgressSide = "tasks" | "plan";
export type TaskLayout = Extract<ProgressView, "board" | "list">;
export type PlanLayout = Extract<ProgressView, "timeline" | "outline">;

export const SIDE_LAYOUTS: Record<ProgressSide, readonly ProgressView[]> = {
  tasks: ["board", "list"],
  plan: ["timeline", "outline"],
};

export const SIDE_LABELS: Record<ProgressSide, string> = { tasks: "Tasks", plan: "Plan" };

export function sideOf(view: ProgressView): ProgressSide {
  return view === "timeline" || view === "outline" ? "plan" : "tasks";
}

export function availableViews(kind: BoardKind): ProgressView[] {
  const policy = boardPolicy(kind);
  return policy.views.filter((v) => v !== "outline" || policy.epicManagement);
}

export function availableSides(kind: BoardKind): ProgressSide[] {
  const views = availableViews(kind);
  return (["tasks", "plan"] as const).filter((side) => views.some((v) => sideOf(v) === side));
}

export function layoutsFor(side: ProgressSide, kind: BoardKind): ProgressView[] {
  return availableViews(kind).filter((v) => sideOf(v) === side);
}

export function parseView(value: string | null | undefined, kind: BoardKind): ProgressView {
  return availableViews(kind).find((v) => v === value) ?? "board";
}

export type RememberedLayouts = { tasks: TaskLayout; plan: PlanLayout };

export const DEFAULT_LAYOUTS: RememberedLayouts = { tasks: "board", plan: "timeline" };

export function layoutForSide(
  side: ProgressSide,
  remembered: RememberedLayouts,
  kind: BoardKind,
): ProgressView {
  const options = layoutsFor(side, kind);
  return options.find((v) => v === remembered[side]) ?? options[0] ?? "board";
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
  dependencies: DependencyFilter | null;
  attention?: boolean;
};

export type DependencyFilter = "blocked" | "blocking";

export const DEPENDENCY_FILTERS: readonly DependencyFilter[] = ["blocked", "blocking"];

export const NO_FILTERS: BoardFilters = { owners: [], story: null, epic: null, offering: null, initiative: null, query: "", overdue: false, dependencies: null };

export type FilterField = "owner" | "story" | "epic" | "offering" | "initiative" | "query" | "overdue" | "dependencies" | "attention";

export function filterFields(kind: BoardKind): FilterField[] {
  switch (kind) {
    case "CoreBoard":
      return ["owner", "overdue", "dependencies"];
    case "EducationBoard":
      return ["owner", "offering", "overdue", "dependencies"];
    case "AlumniOutreach":
      return ["owner", "initiative", "query"];
    default:
      return ["owner", "epic", "story", "overdue", "dependencies"];
  }
}

export function parseFilters(params: URLSearchParams, kind: BoardKind, attentionOn = false): BoardFilters {
  const fields = filterFields(kind);
  const has = (f: FilterField) => fields.includes(f);
  return {
    owners: has("owner") ? (params.get(PARAMS.owner) ?? "").split(",").filter(Boolean) : [],
    story: has("story") ? params.get(PARAMS.story) || null : null,
    epic: has("epic") ? params.get(PARAMS.epic) || null : null,
    offering: has("offering") ? params.get(PARAMS.offering) || null : null,
    initiative: has("initiative") ? params.get(PARAMS.initiative) || null : null,
    query: has("query") ? (params.get(PARAMS.query) ?? "") : "",
    overdue: has("overdue") && params.get(PARAMS.overdue) === "1",
    dependencies: has("dependencies") ? (DEPENDENCY_FILTERS.find((d) => d === params.get(PARAMS.dependencies)) ?? null) : null,
    ...(attentionOn && kind === "Standard" && params.get(PARAMS.attention) === "1" ? { attention: true } : {}),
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
  set(PARAMS.query, next.query || null);
  set(PARAMS.overdue, next.overdue ? "1" : null);
  set(PARAMS.dependencies, next.dependencies);
  set(PARAMS.attention, next.attention ? "1" : null);
}

export function hasActiveFilters(filters: BoardFilters): boolean {
  return activeFilterCount(filters) > 0 || filters.initiative !== null || filters.query.trim() !== "";
}

export function activeFilterCount(filters: BoardFilters): number {
  return (filters.owners.length ? 1 : 0) + (filters.story ? 1 : 0) + (filters.epic ? 1 : 0) + (filters.offering ? 1 : 0) + (filters.overdue ? 1 : 0) + (filters.dependencies ? 1 : 0) + (filters.attention ? 1 : 0);
}

export function isOverdue(task: Pick<ProgressTask, "dueAt" | "status">, todayMs: number): boolean {
  if (!task.dueAt || isTaskFinished(task)) return false;
  return utcDayMs(new Date(task.dueAt).getTime()) < utcDayMs(todayMs);
}

export function matchesDependencies(id: string, filter: DependencyFilter | null, index: DependencyIndex): boolean {
  if (!filter) return true;
  const node = index.get(id);
  if (!node) return false;
  return filter === "blocked" ? isBlocked(node, index) : isBlocking(id, index);
}

export function applyFilters(
  tasks: readonly ProgressTask[],
  filters: BoardFilters,
  todayMs: number,
  dependencyIndex: DependencyIndex = new Map(),
  attentionIds?: ReadonlySet<string>,
): ProgressTask[] {
  const query = filters.query.trim().toLowerCase();
  return tasks.filter((t) => {
    if (filters.attention && attentionIds && !attentionIds.has(t.id)) return false;
    if (filters.owners.length && !t.assignees.some((a) => filters.owners.includes(a.id))) return false;
    if (filters.story === NO_STORY ? t.storyId !== null : filters.story && t.storyId !== filters.story) return false;
    if (filters.epic && t.epicId !== filters.epic) return false;
    if (filters.offering && t.offeringId !== filters.offering) return false;
    if (filters.initiative && t.epicId !== filters.initiative) return false;
    if (query && !t.title.toLowerCase().includes(query)) return false;
    if (filters.overdue && !isOverdue(t, todayMs)) return false;
    if (!matchesDependencies(t.id, filters.dependencies, dependencyIndex)) return false;
    return true;
  });
}

export function applyPlanFilters<S extends { id: string }, E extends { id: string; stories: readonly S[] }>(
  epics: readonly E[],
  tasks: readonly ProgressTask[],
  filters: BoardFilters,
  todayMs: number,
): E[] {
  const byTask = filters.owners.length > 0 || filters.overdue;
  const story = filters.story && filters.story !== NO_STORY ? filters.story : null;
  if (!byTask && !filters.epic && !story) return [...epics];
  const matching = byTask
    ? tasks.filter(
        (t) =>
          (!filters.owners.length || t.assignees.some((a) => filters.owners.includes(a.id))) &&
          (!filters.overdue || isOverdue(t, todayMs)),
      )
    : tasks;
  const storyIds = new Set(matching.map((t) => t.storyId).filter((id): id is string => !!id));
  const epicIds = new Set(matching.map((t) => t.epicId).filter((id): id is string => !!id));
  return epics.flatMap((e) => {
    if (filters.epic && e.id !== filters.epic) return [];
    let stories = e.stories;
    if (story) stories = stories.filter((s) => s.id === story);
    if (byTask) stories = stories.filter((s) => storyIds.has(s.id));
    if (story && stories.length === 0) return [];
    if (byTask && stories.length === 0 && !epicIds.has(e.id)) return [];
    return [stories === e.stories ? e : { ...e, stories }];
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

/** A board's own address with a side panel open, for a link made away from that board. */
export function boardSideHref(projectId: string, kind: string | null | undefined, panel: NonNullable<SidePanelState>): string {
  const tab = kind === "CoreBoard" || kind === "EducationBoard" ? "" : "tab=progress&";
  return `${boardBasePath(projectId, kind)}?${tab}side=${formatSide(panel)}`;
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
  blockedBy: "Blocked by",
  alum: "Alum",
  initiative: "Initiative",
  role: "Role",
  lastEmail: "Last email",
};

export function listColumns(kind: BoardKind): ListColumn[] {
  return [...boardPolicy(kind).display.listColumns];
}

export const PLAN_COLUMNS = ["status", "sprints", "done", "owner"] as const;
export type PlanColumn = (typeof PLAN_COLUMNS)[number];

export const PLAN_COLUMN_LABELS: Record<PlanColumn, string> = {
  status: "Status",
  sprints: "Sprints",
  done: "Tasks done",
  owner: "Owner",
};

export type DisplayPrefs = {
  group: GroupBy;
  cardFields: CardFields;
  showEmptyGroups: boolean;
  showDone: boolean;
  columns: Partial<Record<ListColumn, boolean>>;
  layouts: RememberedLayouts;
  collapsedEpics: Record<string, boolean>;
  showArchived: boolean;
  planColumns: Record<PlanColumn, boolean>;
  expandStories: boolean;
  showMilestones: boolean;
};

export function defaultDisplayPrefs(kind: BoardKind): DisplayPrefs {
  const columns: Partial<Record<ListColumn, boolean>> = {};
  for (const c of listColumns(kind)) columns[c] = c !== "epic" && c !== "blockedBy";
  return {
    group: "status",
    cardFields: { parent: true, owner: true, deadline: true, carry: true, status: true, email: true },
    showEmptyGroups: false,
    showDone: true,
    columns,
    layouts: { ...DEFAULT_LAYOUTS },
    collapsedEpics: {},
    showArchived: false,
    planColumns: { status: true, sprints: true, done: true, owner: true },
    expandStories: false,
    showMilestones: true,
  };
}

function sanitizeLayouts(raw: Record<string, unknown>): RememberedLayouts {
  const stored = (raw.layouts && typeof raw.layouts === "object" ? raw.layouts : {}) as Record<string, unknown>;
  const migratedPlan: PlanLayout = raw.listMode === "plan" ? "outline" : DEFAULT_LAYOUTS.plan;
  return {
    tasks: stored.tasks === "list" ? "list" : "board",
    plan: stored.plan === "timeline" || stored.plan === "outline" ? stored.plan : migratedPlan,
  };
}

function sanitizePlanColumns(raw: unknown): Record<PlanColumn, boolean> {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(PLAN_COLUMNS.map((c) => [c, typeof source[c] === "boolean" ? source[c] : true])) as Record<PlanColumn, boolean>;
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
    layouts: sanitizeLayouts(r),
    collapsedEpics: sanitizeCollapsed(r.collapsedEpics),
    showArchived: bool(r.showArchived, base.showArchived),
    planColumns: sanitizePlanColumns(r.planColumns),
    expandStories: bool(r.expandStories, base.expandStories),
    showMilestones: bool(r.showMilestones, base.showMilestones),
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
