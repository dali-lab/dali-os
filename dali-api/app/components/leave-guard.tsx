import { useEffect, useRef } from "react";
import { useBlocker, type Location } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { DISCARD_CHANGES } from "~/components/ui/dialog-context";

type Blocks = (move: { currentLocation: Location; nextLocation: Location }) => boolean;
type Guard = { dirty: () => boolean; blocks: Blocks };

const guards = new Set<Guard>();
let bypassed = false;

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
export function useLeaveGuard({ dirty, blocks }: Guard) {
  const latest = useRef<Guard>({ dirty, blocks });
  latest.current = { dirty, blocks };
  useEffect(() => {
    const guard: Guard = { dirty: () => latest.current.dirty(), blocks: (move) => latest.current.blocks(move) };
    guards.add(guard);
    return () => {
      guards.delete(guard);
    };
  }, []);
}

/** One per app: the router takes one blocker at a time, so every form with edits shares this one. */
export function LeaveGuard() {
  const dialog = useDialog();
  const blocker = useBlocker((move) => !bypassed && [...guards].some((g) => g.dirty() && g.blocks(move)));
  const asking = useRef(false);

  useEffect(() => {
    if (blocker.state !== "blocked" || asking.current) return;
    asking.current = true;
    void dialog.confirm(DISCARD_CHANGES).then((leave) => {
      asking.current = false;
      if (leave) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker, dialog]);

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
