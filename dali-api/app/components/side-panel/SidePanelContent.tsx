import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router";
import { leaveWithoutAsking, useLeaveGuard } from "~/components/leave-guard";
import { PanelFrame, type PanelCrumb, type PanelNav } from "~/components/side-panel/PanelFrame";
import { useSidePanelSlot } from "~/components/side-panel/slot";
import { useDialog } from "~/components/ui/dialog";
import { DISCARD_CHANGES } from "~/components/ui/dialog-context";
import { SIDE_PARAM, isGlobalSidePanel, parseSidePanel } from "~/lib/side-panel";

export type SidePanelContentProps = {
  type: string;
  id: string;
  title: string;
  crumbs?: PanelCrumb[];
  icon?: string | null;
  fullPageHref?: string | null;
  nav?: PanelNav;
  isDirty?: () => boolean;
  returnFocus?: HTMLElement | null | (() => HTMLElement | null);
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
};

export const SLIDE_OUT_MS = 220;

function slideOut(aside: Element | null): Animation | null {
  if (!aside?.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return null;
  return aside.animate([{ transform: "none" }, { transform: "translateX(100%)" }], {
    duration: SLIDE_OUT_MS,
    easing: "cubic-bezier(0.23, 1, 0.32, 1)",
    fill: "forwards",
  });
}

export function SidePanelContent(props: SidePanelContentProps) {
  const slot = useSidePanelSlot();
  const [params] = useSearchParams();
  const named = parseSidePanel(params.get(SIDE_PARAM));
  const element = slot?.element ?? null;
  const shown = element !== null && !isGlobalSidePanel(named);
  const setOccupied = slot?.setOccupied;
  useLayoutEffect(() => {
    if (!shown) return;
    setOccupied?.(true);
    return () => setOccupied?.(false);
  }, [shown, setOccupied]);
  if (!shown) return null;
  return createPortal(<ConnectedPanel {...props} />, element);
}

function ConnectedPanel({
  type,
  id,
  title,
  crumbs,
  icon,
  fullPageHref,
  nav,
  isDirty,
  returnFocus,
  onClose,
  children,
  footer,
}: SidePanelContentProps) {
  const dialog = useDialog();
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  const opener = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, []);

  const confirmDiscard = useCallback(async () => {
    if (!dirtyRef.current?.()) return true;
    return dialog.confirm(DISCARD_CHANGES);
  }, [dialog]);

  const guard = useCallback(
    (action: () => void) => async () => {
      if (!(await confirmDiscard())) return;
      leaveWithoutAsking(action);
    },
    [confirmDiscard],
  );

  const leaving = useRef<Animation | null>(null);
  useEffect(() => () => leaving.current?.cancel(), [type, id]);

  const close = useCallback(async () => {
    if (leaving.current?.playState === "running") return;
    if (!(await confirmDiscard())) return;
    leaving.current = slideOut(document.querySelector(`aside[data-side-panel="${type}"]`));
    if (leaving.current) {
      delete document.documentElement.dataset.sidePanelOpen;
      await leaving.current.finished.catch(() => {});
    }
    leaveWithoutAsking(onClose);
    const target = typeof returnFocus === "function" ? returnFocus() : (returnFocus ?? opener.current);
    if (target?.isConnected) target.focus();
  }, [confirmDiscard, type, onClose, returnFocus]);

  useLeaveGuard({
    dirty: () => !!dirtyRef.current?.(),
    blocks: ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search,
  });

  const guardedNav: PanelNav | undefined = nav && {
    position: nav.position,
    prev: nav.prev && guard(nav.prev),
    next: nav.next && guard(nav.next),
  };

  return (
    <PanelFrame
      panel={{ type, id }}
      title={title}
      crumbs={crumbs}
      icon={icon}
      fullPageHref={fullPageHref}
      nav={guardedNav}
      focusHeading
      onClose={() => void close()}
      footer={footer}
    >
      {children}
    </PanelFrame>
  );
}
