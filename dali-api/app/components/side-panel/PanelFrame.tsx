import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronDown, ChevronRight, ChevronsRight, ChevronUp, Link2, Maximize2, SquareArrowOutUpRight } from "lucide-react";
import { isInFloatingLayer, Tooltip } from "~/components/ui/floating";
import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider, usePageBarTargetSetters } from "~/components/shell/page-bar-slot";
import { cn } from "~/lib/cn";
import { useOptionalToast } from "~/components/ui/toast";
import { copyText } from "~/lib/clipboard";
import { isGlobalSidePanel, setKeptSidePanel, sidePanelHref, type RecordSidePanel } from "~/lib/side-panel";
import { iconButtonClass } from "~/components/ui/IconButton";

export const SIDE_PANEL_WIDTH_VAR = "--side-panel-w";
const SHARE_KEY = "dali:side-panel:share";
const RECORD_SHARE_KEY = "dali:side-panel:record-share";
export const RECORD_PANEL_WIDTH = 480;
export const STEP_DEBOUNCE_MS = 150;
const DEFAULT_BAR_HEIGHT = 54;
const PRE_MEASURE_WIDTH = 520;
const MIN_WIDTH = 360;
const MIN_PAGE_WIDTH = 480;
const DEFAULT_SHARE = 0.45;
const MAX_SHARE = 0.6;

export function clampPanelWidth(width: number, viewport: number): number {
  return Math.round(Math.max(MIN_WIDTH, Math.min(width, viewport * MAX_SHARE)));
}

/** The width before anyone drags: a share of the window that leaves the page a usable column beside it. */
export function defaultPanelWidth(viewport: number, rowWidth: number): number {
  return clampPanelWidth(Math.min(viewport * DEFAULT_SHARE, rowWidth - MIN_PAGE_WIDTH), viewport);
}

export function parsePanelShare(saved: string | null): number | null {
  const share = Number(saved);
  return saved && Number.isFinite(share) && share > 0 && share <= 1 ? share : null;
}

function readShare(key: string): number | null {
  try {
    return parsePanelShare(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function editingElement(el: Element | null): HTMLElement | null {
  if (!(el instanceof HTMLElement)) return null;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return el;
  return el.closest<HTMLElement>('[contenteditable=""], [contenteditable="true"]');
}

export type PanelCrumb = { id: string; label: string; color?: string; onSelect?: () => void };

export type PanelNav = { prev?: () => void; next?: () => void; position?: string };

/** Previous, next and "2 of 9" for a record among the ones its list shows. */
export function panelNav(ids: readonly string[], id: string, open: (id: string) => void): PanelNav | undefined {
  const at = ids.indexOf(id);
  if (at < 0) return undefined;
  return {
    position: `${at + 1} of ${ids.length}`,
    prev: at > 0 ? () => open(ids[at - 1]!) : undefined,
    next: at < ids.length - 1 ? () => open(ids[at + 1]!) : undefined,
  };
}

export type PanelFrameProps = {
  panel: RecordSidePanel;
  title: string;
  crumbs?: PanelCrumb[];
  icon?: string | null;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  fullPageHref?: string | null;
  nav?: PanelNav;
  focusHeading?: boolean;
};

export function PanelFrame(props: PanelFrameProps) {
  return (
    <PageBarSlotProvider>
      <PanelFrameInner {...props} />
    </PageBarSlotProvider>
  );
}

function modalOpen(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

function PanelFrameInner({
  panel,
  title,
  crumbs,
  icon = null,
  onClose,
  children,
  footer,
  fullPageHref,
  nav,
  focusHeading = false,
}: PanelFrameProps) {
  const { actionsRef } = usePageBarTargetSetters();
  const toast = useOptionalToast();
  const record = !isGlobalSidePanel(panel);
  const shareKey = record ? RECORD_SHARE_KEY : SHARE_KEY;
  const fullPage = fullPageHref !== undefined ? fullPageHref : sidePanelHref(panel);
  const [width, setWidth] = useState(record ? RECORD_PANEL_WIDTH : PRE_MEASURE_WIDTH);
  const [bar, setBar] = useState({ top: 0, height: DEFAULT_BAR_HEIGHT });
  const asideRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startW: number; next: number; frame: number } | null>(null);
  const navRef = useRef(nav);
  navRef.current = nav;
  const lastStep = useRef(Number.NEGATIVE_INFINITY);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isInFloatingLayer(document.activeElement)) return;
      if (e.key === "Escape") {
        const editing = editingElement(document.activeElement);
        if (editing) {
          editing.blur();
          return;
        }
        onClose();
        return;
      }
      if ((e.key !== "j" && e.key !== "k") || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const step = e.key === "j" ? navRef.current?.next : navRef.current?.prev;
      if (!step || editingElement(document.activeElement) || modalOpen()) return;
      e.preventDefault();
      const now = Date.now();
      if (now - lastStep.current < STEP_DEBOUNCE_MS) return;
      lastStep.current = now;
      step();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (focusHeading) headingRef.current?.focus({ preventScroll: true });
  }, [focusHeading]);

  useLayoutEffect(() => {
    const fit = () => {
      const viewport = window.innerWidth;
      const share = readShare(shareKey);
      const rowWidth = asideRef.current?.parentElement?.clientWidth ?? viewport;
      if (share) setWidth(clampPanelWidth(share * viewport, viewport));
      else setWidth(record ? clampPanelWidth(RECORD_PANEL_WIDTH, viewport) : defaultPanelWidth(viewport, rowWidth));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [shareKey, record]);

  useLayoutEffect(() => {
    const alignToPageBar = () => {
      const rect = document.querySelector("[data-page-bar]")?.getBoundingClientRect();
      if (!rect || rect.height <= 0) return;
      const top = Math.max(0, Math.round(rect.top));
      const height = Math.round(rect.height);
      setBar((prev) => (prev.top === top && prev.height === height ? prev : { top, height }));
    };
    alignToPageBar();
    // Opening the panel shortens the page, so the bar can still be moving when it is first measured.
    const settled = requestAnimationFrame(alignToPageBar);
    window.addEventListener("scroll", alignToPageBar, { passive: true });
    window.addEventListener("resize", alignToPageBar);
    return () => {
      cancelAnimationFrame(settled);
      window.removeEventListener("scroll", alignToPageBar);
      window.removeEventListener("resize", alignToPageBar);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.sidePanelOpen = record ? "lg" : "md";
    return () => {
      root.style.removeProperty(SIDE_PANEL_WIDTH_VAR);
      delete root.dataset.sidePanelOpen;
      delete root.dataset.sidePanelResizing;
    };
  }, [record]);

  useEffect(() => {
    document.documentElement.style.setProperty(SIDE_PANEL_WIDTH_VAR, `${width}px`);
  }, [width]);

  const writeWidth = (next: number) => {
    const px = `${next}px`;
    asideRef.current?.style.setProperty(SIDE_PANEL_WIDTH_VAR, px);
    document.documentElement.style.setProperty(SIDE_PANEL_WIDTH_VAR, px);
  };

  useEffect(
    () => () => {
      if (dragRef.current?.frame) cancelAnimationFrame(dragRef.current.frame);
    },
    [],
  );

  const onPointerDown = (e: React.PointerEvent) => {
    dragRef.current = { startX: e.clientX, startW: width, next: width, frame: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    document.documentElement.dataset.sidePanelResizing = "";
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    drag.next = clampPanelWidth(drag.startW + drag.startX - e.clientX, window.innerWidth);
    if (drag.frame) return;
    drag.frame = requestAnimationFrame(() => {
      drag.frame = 0;
      writeWidth(drag.next);
    });
  };
  const onPointerUp = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (drag.frame) cancelAnimationFrame(drag.frame);
    writeWidth(drag.next);
    delete document.documentElement.dataset.sidePanelResizing;
    setWidth(drag.next);
    try {
      window.localStorage.setItem(shareKey, String(drag.next / window.innerWidth));
    } catch {
      // the width just won't be remembered
    }
  };

  const copyLink = async () => {
    if (await copyText(window.location.href)) toast?.success("Link copied");
    else toast?.error("Could not copy the link.");
  };

  return (
    <aside
      ref={asideRef}
      aria-label={title || "Side panel"}
      data-side-panel={panel.type}
      style={{ "--side-panel-w": `${width}px`, "--panel-top": `${bar.top}px` } as React.CSSProperties}
      className={cn(
        "fixed inset-0 z-40 flex flex-col bg-popover motion-safe:animate-side-panel-in",
        record
          ? "lg:inset-auto lg:bottom-0 lg:right-0 lg:top-[var(--panel-top)] lg:z-30 lg:w-[var(--side-panel-w)] lg:border-l lg:border-border lg:shadow-[-8px_0_24px_var(--color-os-hover)]"
          : "md:inset-auto md:bottom-0 md:right-0 md:top-[var(--panel-top)] md:z-30 md:w-[var(--side-panel-w)] md:border-l md:border-border md:shadow-[-8px_0_24px_var(--color-os-hover)]",
      )}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize side panel"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={cn("absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize", record ? "lg:block" : "md:block")}
      />
      <div
        style={{ height: bar.height }}
        className="flex shrink-0 items-center gap-1 border-b border-border px-2"
      >
        <Tooltip
          content={
            <>
              Close <span className="ml-1 opacity-70">Esc</span>
            </>
          }
        >
          <button type="button" aria-label="Close panel" onClick={onClose} className={iconButtonClass("md")}>
            <ChevronsRight className="size-icon-lg" aria-hidden />
          </button>
        </Tooltip>
        {fullPage && panel.type !== "help" && (
          <Tooltip content="Open full page">
            <Link to={fullPage} aria-label="Open full page" className={iconButtonClass("md")}>
              <Maximize2 className="size-icon" aria-hidden />
            </Link>
          </Tooltip>
        )}
        {(icon || title || crumbs?.length) && (
          <div
            ref={headingRef}
            role="heading"
            aria-level={2}
            tabIndex={-1}
            className="ml-1 flex min-w-0 items-center gap-1.5 text-sm font-normal text-muted-foreground outline-none"
          >
            {icon && <span aria-hidden className="shrink-0">{icon}</span>}
            {crumbs?.length ? (
              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 font-semibold">
                {crumbs.map((c, i) => (
                  <span key={c.id} className="flex min-w-0 items-center gap-1.5">
                    {i > 0 && <ChevronRight className="size-icon-sm shrink-0" aria-hidden />}
                    {c.onSelect ? (
                      <button type="button" onClick={c.onSelect} className="truncate hover:underline" style={{ color: c.color }}>
                        {c.label}
                      </button>
                    ) : (
                      <span className="truncate" style={{ color: c.color }}>
                        {c.label}
                      </span>
                    )}
                  </span>
                ))}
              </nav>
            ) : (
              <span className="truncate">{title}</span>
            )}
          </div>
        )}
        <div className="flex-1" />
        {nav?.position && (
          <span aria-live="polite" className="shrink-0 px-1 text-xs tabular-nums text-muted-foreground">
            {nav.position}
          </span>
        )}
        {nav && (
          <>
            <Tooltip
              content={
                <>
                  Previous <span className="ml-1 opacity-70">K</span>
                </>
              }
            >
              <button
                type="button"
                aria-label="Previous"
                aria-keyshortcuts="k"
                disabled={!nav.prev}
                onClick={nav.prev}
                className={iconButtonClass("md")}
              >
                <ChevronUp className="size-icon" aria-hidden />
              </button>
            </Tooltip>
            <Tooltip
              content={
                <>
                  Next <span className="ml-1 opacity-70">J</span>
                </>
              }
            >
              <button
                type="button"
                aria-label="Next"
                aria-keyshortcuts="j"
                disabled={!nav.next}
                onClick={nav.next}
                className={iconButtonClass("md")}
              >
                <ChevronDown className="size-icon" aria-hidden />
              </button>
            </Tooltip>
          </>
        )}
        <div ref={actionsRef} className="flex items-center gap-1 empty:hidden" />
        {fullPage && panel.type === "help" && (
          <Link
            to={fullPage}
            onClick={() => setKeptSidePanel(null)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:bg-os-hover hover:text-foreground"
          >
            <SquareArrowOutUpRight className="size-icon-sm" aria-hidden />
            Open in Help
          </Link>
        )}
        <OverflowMenu
          shellItems={[{ group: "link", key: "copy-link", label: "Copy link", icon: Link2, onSelect: () => void copyLink() }]}
        />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4", record && "pt-3")}>{children}</div>
      {footer && <div className="shrink-0 px-4">{footer}</div>}
    </aside>
  );
}
