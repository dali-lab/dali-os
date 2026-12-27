import { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { useBlocker, useNavigate, type Location } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { getTabsSnapshot, tabActions } from "~/lib/desktop-tabs-store";
import { addTabForm, tabHasEdits } from "~/lib/tab-edits";
import { DISCARD_CHANGES, leaveDialog } from "~/components/ui/dialog-context";

type Blocks = (move: { currentLocation: Location; nextLocation: Location }) => boolean;
type Save = {
  /** Starts the save. False when the form can't be saved as it stands. */
  start: () => boolean;
  saving: () => boolean;
};
type Guard = {
  dirty: () => boolean;
  blocks: Blocks;
  /** Offers "Save and leave". */
  save?: Save;
  /** The fields that changed, by label. */
  changed?: () => readonly string[];
};

/** How long a save has to start, and then its page to catch up, before it counts as refused. */
const SAVE_START_MS = 1000;
const SAVE_SETTLE_MS = 300;

const guards = new Set<Guard>();
const watchers = new Set<() => void>();
let bypassed = false;
let askToDrop: (() => Promise<boolean>) | null = null;

/** Another window tab: the page stays mounted with its edits. */
const keepsPage = ({ state }: Location) => state?.tabSwitch === true && state.keepPanel !== true;

const PAGE_TAB = ["tab"];

/** The `blocks` of a page form: another page, or a change to one of these search params. */
export const leavesPage =
  (params: readonly string[] = PAGE_TAB): Blocks =>
  ({ currentLocation, nextLocation }) => {
    if (currentLocation.pathname !== nextLocation.pathname) return true;
    const from = new URLSearchParams(currentLocation.search);
    const to = new URLSearchParams(nextLocation.search);
    return params.some((param) => from.get(param) !== to.get(param));
  };

/** The desktop tab a page is in, so its edits are still known about while the tab is in the background. */
export const PageTabContext = createContext<string | null>(null);

/** Runs `move`, asking first if closing these desktop tabs would drop edits. */
export function askBeforeDropping(tabIds: readonly string[], move: () => void) {
  const { activeId } = getTabsSnapshot();
  const drops = tabIds.some((id) => tabHasEdits(id) || (id === activeId && [...guards].some((g) => g.dirty())));
  if (!askToDrop || !drops) return move();
  void askToDrop().then((drop) => {
    if (drop) leaveWithoutAsking(move);
  });
}

/** Runs a move that already asked, or that drops the edits on purpose. */
export function leaveWithoutAsking(move: () => void) {
  bypassed = true;
  try {
    move();
  } finally {
    bypassed = false;
  }
}

/** Asks before a move that `blocks` names drops the edits, while `dirty`. Needs `LeaveGuard` in the app. */
export function useLeaveGuard(guard: Guard) {
  const latest = useRef(guard);
  latest.current = guard;
  const canSave = guard.save !== undefined;
  const tab = useRef<string | null>(null);
  tab.current = useContext(PageTabContext);
  const leaveTab = useRef<(() => void) | null>(null);
  useEffect(() => {
    const live: Guard = {
      dirty: () => latest.current.dirty(),
      blocks: (move) => latest.current.blocks(move),
      changed: () => latest.current.changed?.() ?? [],
      save: canSave
        ? { start: () => latest.current.save?.start() ?? false, saving: () => latest.current.save?.saving() ?? false }
        : undefined,
    };
    guards.add(live);
    leaveTab.current?.();
    leaveTab.current = addTabForm({ tab: () => tab.current, dirty: live.dirty });
    return () => {
      guards.delete(live);
      // A page that leaves while its tab is open in the background is only hidden, and keeps its edits.
      const { tabs, activeId } = getTabsSnapshot();
      if (tab.current === activeId || !tabs.some((t) => t.id === tab.current)) leaveTab.current?.();
      watchers.forEach((check) => check());
    };
  }, [canSave]);
  useEffect(() => watchers.forEach((check) => check()));
}

/** One per app: the router takes one blocker at a time, so every form with edits shares this one. */
export function LeaveGuard() {
  const dialog = useDialog();
  const navigate = useNavigate();
  const blocker = useBlocker(
    (move) => !bypassed && !keepsPage(move.nextLocation) && [...guards].some((g) => g.dirty() && g.blocks(move)),
  );
  const latest = useRef(blocker);
  latest.current = blocker;
  const asking = useRef(false);

  useEffect(() => {
    askToDrop = () => dialog.confirm(DISCARD_CHANGES);
    return () => {
      askToDrop = null;
    };
  }, [dialog]);

  const saveAndLeave = useCallback(
    (dirty: Guard[], target: Location) => {
      const done = (saved: boolean) => {
        watchers.delete(check);
        if (timer) clearTimeout(timer);
        asking.current = false;
        const now = latest.current;
        if (!saved) {
          tabActions.undoStep();
          now.reset?.();
        } else if (now.state === "blocked") now.proceed();
        else leaveWithoutAsking(() => void navigate(target));
      };
      const check = () => {
        const waiting = dirty.filter((g) => guards.has(g));
        if (waiting.some((g) => g.save?.saving())) {
          if (timer) clearTimeout(timer);
          timer = null;
        } else if (!waiting.some((g) => g.dirty())) done(true);
        else timer ??= setTimeout(() => done(false), SAVE_SETTLE_MS);
      };
      let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => done(false), SAVE_START_MS);
      watchers.add(check);
      const refused = dirty.map((g) => g.save?.start() ?? false).includes(false);
      if (refused) done(false);
    },
    [navigate],
  );

  useEffect(() => {
    if (blocker.state !== "blocked" || asking.current) return;
    asking.current = true;
    const target = blocker.location;
    const dirty = [...guards].filter((g) => g.dirty());
    const ask = dirty.every((g) => g.save)
      ? dialog.choose(leaveDialog(dirty.flatMap((g) => g.changed?.() ?? [])))
      : dialog.confirm(DISCARD_CHANGES).then((leave) => (leave ? "leave" : null));
    void ask.then((answer) => {
      if (answer === "save") {
        saveAndLeave(dirty, target);
        return;
      }
      asking.current = false;
      if (answer === "leave") blocker.proceed();
      else {
        tabActions.undoStep();
        blocker.reset();
      }
    });
  }, [blocker, dialog, saveAndLeave]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (![...guards].some((g) => g.dirty())) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  return null;
}
