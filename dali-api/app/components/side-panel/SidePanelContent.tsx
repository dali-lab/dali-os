import { useCallback, useEffect, useLayoutEffect, useRef, type MutableRefObject, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBlocker, useSearchParams } from "react-router";
import { PanelFrame, type PanelCrumb, type PanelNav } from "~/components/side-panel/PanelFrame";
import { useSidePanelSlot } from "~/components/side-panel/slot";
import { useDialog } from "~/components/ui/dialog";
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
  const bypass = useRef(false);
  const opener = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, []);

  const confirmDiscard = useCallback(async () => {
    if (!dirtyRef.current?.()) return true;
    return dialog.confirm({
      title: "Discard changes?",
      description: "Your changes haven't been saved.",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      tone: "destructive",
    });
  }, [dialog]);

  const guard = useCallback(
    (action: () => void) => async () => {
      if (!(await confirmDiscard())) return;
      bypass.current = true;
      try {
        action();
      } finally {
        bypass.current = false;
      }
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
    bypass.current = true;
    try {
      onClose();
    } finally {
      bypass.current = false;
    }
    const target = typeof returnFocus === "function" ? returnFocus() : (returnFocus ?? opener.current);
    if (target?.isConnected) target.focus();
  }, [confirmDiscard, type, onClose, returnFocus]);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current?.()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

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
      {isDirty && <NavigationGuard dirtyRef={dirtyRef} bypass={bypass} confirmDiscard={confirmDiscard} />}
      {children}
    </PanelFrame>
  );
}

function NavigationGuard({
  dirtyRef,
  bypass,
  confirmDiscard,
}: {
  dirtyRef: MutableRefObject<(() => boolean) | undefined>;
  bypass: MutableRefObject<boolean>;
  confirmDiscard: () => Promise<boolean>;
}) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !bypass.current &&
      !!dirtyRef.current?.() &&
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );
  const asking = useRef(false);
  useEffect(() => {
    if (blocker.state !== "blocked" || asking.current) return;
    asking.current = true;
    void confirmDiscard().then((ok) => {
      asking.current = false;
      if (ok) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker, confirmDiscard]);
  return null;
}
