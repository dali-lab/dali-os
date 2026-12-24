import { useQueuedSearchParams } from "~/hooks/useQueuedSearchParams";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { type SetURLSearchParams } from "react-router";
import { recordPanelWriteOptions } from "~/components/side-panel/use-side-panel";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { useProgress } from "./context";
import { flattenSprints, type FlatSprint } from "./sprints";
import type { BoardKind, ProgressTask } from "./types";
import {
  PARAMS,
  activeFilterCount,
  applyDueToParams,
  applyFiltersToParams,
  applyDue,
  parseDue,
  usesDueFilter,
  applySideToParams,
  availableViews,
  browserStorage,
  defaultDisplayPrefs,
  displayStorageKey,
  layoutForSide,
  layoutsFor,
  availableSides,
  sideOf,
  formatSprintParam,
  SPRINT_ALL,
  allSprintsAvailable,
  isAllSprintsParam,
  parseFilters,
  parseSide,
  parseSprintParam,
  parseView,
  readStoredDisplayPrefs,
  resolveDisplayPrefs,
  resolveSelectedSprint,
  writeStoredDisplayPrefs,
  NO_FILTERS,
  NO_STORY,
  type BoardFilters,
  type DueFilter,
  type DisplayPrefs,
  type GroupBy,
  type ProgressSide,
  type ProgressView,
  type SideKind,
  type SidePanelState,
} from "./state";

const URL_WRITE = { replace: true, preventScrollReset: true } as const;

type WriteOptions = Parameters<SetURLSearchParams>[1];

function useParamWriter(options: () => WriteOptions = () => URL_WRITE) {
  const [, setSearchParams] = useQueuedSearchParams();
  return useCallback(
    (mutate: (params: URLSearchParams) => void) =>
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        mutate(next);
        return next;
      }, options()),
    [setSearchParams, options],
  );
}

export function useProgressView(): {
  view: ProgressView;
  views: ProgressView[];
  side: ProgressSide;
  sides: ProgressSide[];
  layouts: ProgressView[];
  unified: boolean;
  setView: (next: ProgressView) => void;
  setSide: (next: ProgressSide) => void;
} {
  const { boardKind } = useProgress();
  const unified = useFeatureFlag("epic-story-management");
  const [params] = useQueuedSearchParams();
  const write = useParamWriter();
  const { prefs } = useDisplayPrefs();
  const view = parseView(params.get(PARAMS.view), boardKind, unified);
  const side = sideOf(view);
  const setView = useCallback(
    (next: ProgressView) =>
      write((p) => {
        if (next === "board") p.delete(PARAMS.view);
        else p.set(PARAMS.view, next);
      }),
    [write],
  );
  const setSide = useCallback(
    (next: ProgressSide) => setView(layoutForSide(next, prefs.layouts, boardKind, unified)),
    [setView, prefs.layouts, boardKind, unified],
  );
  return {
    view,
    views: availableViews(boardKind, unified),
    side,
    sides: availableSides(boardKind, unified),
    layouts: layoutsFor(side, boardKind, unified),
    unified,
    setView,
    setSide,
  };
}

export function useRememberLayout(): void {
  const { view, side, unified } = useProgressView();
  const { prefs, setPrefs } = useDisplayPrefs();
  const remembered = prefs.layouts[side];
  useEffect(() => {
    if (!unified || remembered === view) return;
    setPrefs((current) => ({ layouts: { ...current.layouts, [side]: view } }));
  }, [view, side, unified, remembered, setPrefs]);
}

export type SprintSelection = {
  sprints: FlatSprint[];
  selected: FlatSprint | null;
  current: FlatSprint | null;
  isCurrent: boolean;
  all: boolean;
  canPrev: boolean;
  canNext: boolean;
  setSprint: (startsOn: number | null) => void;
  setAll: () => void;
  step: (delta: -1 | 1) => void;
};

export function useSprintSelection(): SprintSelection {
  const { data } = useProgress();
  const { view } = useProgressView();
  const [params] = useQueuedSearchParams();
  const write = useParamWriter();
  const all = allSprintsAvailable(view) && isAllSprintsParam(params.get(PARAMS.sprint));
  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const current = useMemo(
    () => sprints.find((s) => s.startsOn === data.currentSprintStart) ?? null,
    [sprints, data.currentSprintStart],
  );
  const selected = resolveSelectedSprint(parseSprintParam(params.get(PARAMS.sprint)), sprints, data.currentSprintStart);
  const index = selected ? sprints.findIndex((s) => s.startsOn === selected.startsOn) : -1;

  const setSprint = useCallback(
    (startsOn: number | null) =>
      write((p) => {
        if (startsOn === null || startsOn === data.currentSprintStart) p.delete(PARAMS.sprint);
        else p.set(PARAMS.sprint, formatSprintParam(startsOn));
      }),
    [write, data.currentSprintStart],
  );
  const setAll = useCallback(() => write((p) => p.set(PARAMS.sprint, SPRINT_ALL)), [write]);
  const step = useCallback(
    (delta: -1 | 1) => {
      if (all) return;
      const target = sprints[index + delta];
      if (target) setSprint(target.startsOn);
    },
    [sprints, index, setSprint, all],
  );

  return {
    sprints,
    selected,
    current,
    isCurrent: !all && !!selected && selected.startsOn === data.currentSprintStart,
    all,
    canPrev: !all && index > 0,
    canNext: !all && index >= 0 && index < sprints.length - 1,
    setSprint,
    setAll,
    step,
  };
}

export function useDueFilter(): {
  due: DueFilter;
  active: boolean;
  setDue: (next: DueFilter) => void;
  scope: <T extends { dueAt: string | null; status: ProgressTask["status"] }>(tasks: readonly T[]) => T[];
} {
  const { boardKind, data } = useProgress();
  const [params] = useQueuedSearchParams();
  const write = useParamWriter();
  const due = parseDue(params.get(PARAMS.due));
  const active = usesDueFilter(boardKind);
  const setDue = useCallback((next: DueFilter) => write((p) => applyDueToParams(p, next)), [write]);
  const todayMs = data.todayMs;
  const scope = useCallback(
    <T extends { dueAt: string | null; status: ProgressTask["status"] }>(tasks: readonly T[]) =>
      active ? applyDue(tasks, due, todayMs) : [...tasks],
    [active, due, todayMs],
  );
  return { due, active, setDue, scope };
}

export function useBoardFilters(): {
  filters: BoardFilters;
  count: number;
  setFilters: (patch: Partial<BoardFilters>) => void;
  clear: () => void;
} {
  const { boardKind, data } = useProgress();
  const attentionOn = !!data.attention;
  const [params] = useQueuedSearchParams();
  const write = useParamWriter();
  const paramString = params.toString();
  const filters = useMemo(
    () => parseFilters(new URLSearchParams(paramString), boardKind, attentionOn),
    [paramString, boardKind, attentionOn],
  );
  const setFilters = useCallback(
    (patch: Partial<BoardFilters>) =>
      write((p) => applyFiltersToParams(p, { ...parseFilters(p, boardKind, attentionOn), ...patch })),
    [write, boardKind, attentionOn],
  );
  const clear = useCallback(() => write((p) => applyFiltersToParams(p, NO_FILTERS)), [write]);
  return { filters, count: activeFilterCount(filters), setFilters, clear };
}

const displayListeners = new Set<() => void>();
const displayCache = new Map<string, { raw: string | null; value: DisplayPrefs }>();
const serverDefaults = new Map<BoardKind, DisplayPrefs>();

function rawStored(key: string): string | null {
  try {
    return browserStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function displaySnapshot(boardId: string, kind: BoardKind): DisplayPrefs {
  const key = displayStorageKey(boardId);
  const raw = rawStored(key);
  const hit = displayCache.get(key);
  if (hit && hit.raw === raw) return hit.value;
  const value = readStoredDisplayPrefs(boardId, kind);
  displayCache.set(key, { raw, value });
  return value;
}

function serverDisplaySnapshot(kind: BoardKind): DisplayPrefs {
  let value = serverDefaults.get(kind);
  if (!value) {
    value = defaultDisplayPrefs(kind);
    serverDefaults.set(kind, value);
  }
  return value;
}

function subscribeDisplay(cb: () => void) {
  displayListeners.add(cb);
  if (typeof window !== "undefined") window.addEventListener("storage", cb);
  return () => {
    displayListeners.delete(cb);
    if (typeof window !== "undefined") window.removeEventListener("storage", cb);
  };
}

type PrefsPatch = Partial<DisplayPrefs> | ((current: DisplayPrefs) => Partial<DisplayPrefs>);

export function useDisplayPrefs(boardKind?: BoardKind): {
  prefs: DisplayPrefs;
  setPrefs: (patch: PrefsPatch) => void;
  setGroup: (group: GroupBy) => void;
  reset: () => void;
} {
  const ctx = useProgress();
  const kind = boardKind ?? ctx.boardKind;
  const boardId = ctx.projectId;
  const [params] = useQueuedSearchParams();
  const write = useParamWriter();
  const stored = useSyncExternalStore(
    subscribeDisplay,
    () => displaySnapshot(boardId, kind),
    () => serverDisplaySnapshot(kind),
  );
  const groupParam = params.get(PARAMS.group);
  const prefs = useMemo(
    () => resolveDisplayPrefs(stored, new URLSearchParams(groupParam ? { group: groupParam } : {}), kind),
    [stored, groupParam, kind],
  );

  const commit = useCallback(
    (next: DisplayPrefs) => {
      writeStoredDisplayPrefs(boardId, next);
      displayCache.set(displayStorageKey(boardId), { raw: rawStored(displayStorageKey(boardId)), value: next });
      displayListeners.forEach((l) => l());
    },
    [boardId],
  );
  const setPrefs = useCallback(
    (patch: PrefsPatch) => {
      const current = displaySnapshot(boardId, kind);
      commit({ ...current, ...(typeof patch === "function" ? patch(current) : patch) });
    },
    [commit, boardId, kind],
  );
  const setGroup = useCallback(
    (group: GroupBy) => {
      commit({ ...displaySnapshot(boardId, kind), group });
      write((p) => {
        if (group === "status") p.delete(PARAMS.group);
        else p.set(PARAMS.group, group);
      });
    },
    [commit, write, boardId, kind],
  );
  const reset = useCallback(() => {
    commit(defaultDisplayPrefs(kind));
    write((p) => p.delete(PARAMS.group));
  }, [commit, write, kind]);

  return { prefs, setPrefs, setGroup, reset };
}

export function usePlanDisplay(): {
  collapsedEpics: Record<string, boolean>;
  setEpicCollapsed: (epicId: string, collapsed: boolean) => void;
  showArchived: boolean;
} {
  const { prefs, setPrefs } = useDisplayPrefs();
  const setEpicCollapsed = useCallback(
    (epicId: string, collapsed: boolean) =>
      setPrefs((current) => ({ collapsedEpics: { ...current.collapsedEpics, [epicId]: collapsed } })),
    [setPrefs],
  );
  return { collapsedEpics: prefs.collapsedEpics, setEpicCollapsed, showArchived: prefs.showArchived };
}

export function useShowLooseTasks(): (epicId: string) => void {
  const { boardKind } = useProgress();
  const { setPrefs } = useDisplayPrefs();
  const write = useParamWriter();
  return useCallback(
    (epicId: string) => {
      setPrefs({ showDone: true });
      write((p) => {
        applyFiltersToParams(p, { ...parseFilters(p, boardKind), epic: epicId, story: NO_STORY });
        p.set(PARAMS.view, "list");
        p.set(PARAMS.sprint, SPRINT_ALL);
      });
    },
    [boardKind, setPrefs, write],
  );
}

export function useSidePanel(): {
  panel: SidePanelState;
  open: (type: SideKind, id: string) => void;
  openTask: (id: string) => void;
  openStory: (id: string) => void;
  openEpic: (id: string) => void;
  close: () => void;
} {
  const [params] = useQueuedSearchParams();
  const write = useParamWriter();
  const side = params.get(PARAMS.side);
  const alias = params.get(PARAMS.taskAlias);
  const alreadyOpen = Boolean(side || alias);
  const writeOpen = useParamWriter(useCallback(() => recordPanelWriteOptions(alreadyOpen), [alreadyOpen]));
  const panel = useMemo(
    () => parseSide(new URLSearchParams({ ...(side ? { side } : {}), ...(alias ? { task: alias } : {}) })),
    [side, alias],
  );
  const open = useCallback((type: SideKind, id: string) => writeOpen((p) => applySideToParams(p, { type, id })), [writeOpen]);
  return {
    panel,
    open,
    openTask: useCallback((id: string) => open("task", id), [open]),
    openStory: useCallback((id: string) => open("story", id), [open]),
    openEpic: useCallback((id: string) => open("epic", id), [open]),
    close: useCallback(() => write((p) => applySideToParams(p, null)), [write]),
  };
}
