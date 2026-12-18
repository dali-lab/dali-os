import { useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react";
import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  shift,
  type Placement,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";
import { isInFloatingLayer } from "./outside";

/** Where a card opens from: a rect, or the element itself so the card follows it when the page scrolls. */
export type CardAnchor = DOMRect | Element;

const MARGIN = 8;
const UNANCHORED_TOP = 72;

export function AnchoredCard({
  anchor,
  onClose,
  ariaLabel,
  className,
  draggable = false,
  excludeRef,
  placement = "right-start",
  fallbackPlacement = "left-start",
  grow = false,
  children,
}: {
  anchor?: CardAnchor | null;
  onClose: () => void;
  ariaLabel?: string;
  className?: string;
  /** A mousedown on a [data-drag-handle] region (not on a button inside it) moves the card until it closes. */
  draggable?: boolean;
  /** A press on this node (usually the trigger) is not an outside press. */
  excludeRef?: RefObject<HTMLElement | null>;
  /** Which side of the anchor the card opens on, and where it flips to when there is no room. */
  placement?: Placement;
  fallbackPlacement?: Placement;
  /** Opens by growing out of the anchor (a hover preview becoming the full card) instead of appearing. */
  grow?: boolean;
  children: ReactNode;
}) {
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null);

  const { refs, floatingStyles, context, isPositioned } = useFloating({
    open: true,
    onOpenChange: (open) => {
      if (!open) onClose();
    },
    strategy: "fixed",
    placement,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(MARGIN),
      flip({ padding: MARGIN, fallbackPlacements: [fallbackPlacement] }),
      shift({ padding: MARGIN }),
    ],
  });

  useLayoutEffect(() => {
    if (!anchor) refs.setPositionReference(null);
    else if (anchor instanceof Element) {
      // Live: the card keeps to the element through scrolls and resizes, and holds
      // its last place if the element is swapped out from under it.
      let last = anchor.getBoundingClientRect();
      refs.setPositionReference({
        contextElement: anchor,
        getBoundingClientRect: () => {
          if (anchor.isConnected) last = anchor.getBoundingClientRect();
          return last;
        },
      });
    } else refs.setPositionReference({ getBoundingClientRect: () => anchor });
    setDragPos(null);
  }, [anchor, refs]);

  // Where the card grows from: the anchor's centre, in the card's own coordinates.
  // Measured once the card has its place, then the grow plays (see .os-grow).
  const [origin, setOrigin] = useState<string | null>(null);
  const grown = useRef(false);
  useLayoutEffect(() => {
    if (!grow || !anchor || !isPositioned || grown.current) return;
    const card = refs.floating.current;
    if (!card) return;
    grown.current = true;
    const r = card.getBoundingClientRect();
    const a = anchor instanceof Element ? anchor.getBoundingClientRect() : anchor;
    setOrigin(`${a.left + a.width / 2 - r.left}px ${a.top + a.height / 2 - r.top}px`);
  }, [grow, anchor, isPositioned, refs]);

  const dismiss = useDismiss(context, {
    outsidePressEvent: "mousedown",
    outsidePress: (event) => {
      if (isInFloatingLayer(event.target)) return false;
      const path = event.composedPath();
      return !(excludeRef?.current && path.includes(excludeRef.current));
    },
  });
  const role = useRole(context, { role: "dialog" });
  const { getFloatingProps } = useInteractions([dismiss, role]);

  const startDrag = (e: ReactMouseEvent) => {
    if (!draggable || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (!target.closest("[data-drag-handle]")) return;
    if (target.closest("button,a,input,select,textarea")) return;
    const card = refs.floating.current;
    if (!card) return;
    e.preventDefault();
    const rect = card.getBoundingClientRect();
    const offX = e.clientX - rect.left;
    const offY = e.clientY - rect.top;
    const onMove = (mev: MouseEvent) => {
      const left = Math.max(MARGIN, Math.min(mev.clientX - offX, window.innerWidth - card.offsetWidth - MARGIN));
      const top = Math.max(MARGIN, Math.min(mev.clientY - offY, window.innerHeight - card.offsetHeight - MARGIN));
      setDragPos({ left, top });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const style = dragPos
    ? { position: "fixed" as const, left: dragPos.left, top: dragPos.top }
    : anchor
      ? floatingStyles
      : { position: "fixed" as const, left: "50%", top: UNANCHORED_TOP, transform: "translateX(-50%)" };

  return (
    <FloatingPortal>
      <FloatingFocusManager context={context} modal={false} initialFocus={-1}>
        <div
          ref={refs.setFloating}
          data-calendar-popover
          aria-label={ariaLabel}
          {...getFloatingProps({
            onMouseDown: (e: ReactMouseEvent) => {
              e.stopPropagation();
              startDrag(e);
            },
          })}
          className={cn("fixed", Z.modal, className)}
          style={style}
        >
          {grow && anchor ? (
            // The outer node is placed by floating-ui (it writes a transform), so
            // the grow lives on this inner one. Hidden until its origin is known.
            <div className={origin ? "os-grow" : "opacity-0"} style={origin ? { transformOrigin: origin } : undefined}>
              {children}
            </div>
          ) : (
            children
          )}
        </div>
      </FloatingFocusManager>
    </FloatingPortal>
  );
}
