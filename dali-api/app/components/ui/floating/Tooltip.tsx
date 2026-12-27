import {
  cloneElement,
  forwardRef,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  autoUpdate,
  flip,
  offset,
  safePolygon,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useMergeRefs,
  useRole,
  useTransitionStyles,
  FloatingPortal,
  type Placement,
  type MiddlewareState,
} from "@floating-ui/react";
import { Info } from "lucide-react";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";
import { TOUCH_HIT_AREA } from "~/components/ui/touch-target";

// The one tooltip primitive. Built on @floating-ui/react like the rest of this
// folder (Popover/Menu/Select) so it flips/shifts off screen edges and portals
// out of overflow-clipped ancestors for free — no hand-rolled box tracking.
//
// Three dresses from one component:
//  • "label" — a compact dark chip for naming an icon-only control ("Delete").
//    Single line, never wraps, no pointer events.
//  • "rich"  — a card-surface panel that WRAPS to ~260px for a sentence or two
//    of explanatory copy (jargon definitions, "why is this disabled"). Hoverable
//    (safePolygon) so the reader can move onto it and select text.
//  • "card"  — the roomier hover card that previews content (a week's note).
//    Not hoverable and one at a time, so it follows the pointer cell to cell.
//
// Opens on hover (after `delay`) and on keyboard focus; dismisses on Escape.
// `role="tooltip"` wires the accessible description automatically.

const LABEL_CLASS =
  "pointer-events-none whitespace-nowrap rounded-lg bg-foreground px-2 py-1 text-xs font-medium text-background shadow-[0_8px_24px_var(--color-os-shadow)]";

// Moving from one tip's trigger to the next while a tip is open, or within this
// window of one closing, opens the next at once with no fade, so scanning a row
// of icons or week cells doesn't wait out the delay at every step.
const WARM_MS = 300;
let lastClosedAt = 0;
let openTips = 0;
// Tips still fading out. A warm open cuts their fade, so two never stack.
const fading = new Set<() => void>();
// Open hover cards. Only one shows at a time: opening one closes the rest, so
// sweeping across a row of week cells never leaves a card behind on the last one.
const openCards = new Set<() => void>();

const RICH_CLASS =
  "max-w-[260px] rounded-os-item border border-os-container bg-os-raised px-3 py-2 text-xs leading-relaxed text-foreground shadow-[0_16px_40px_var(--color-os-shadow)]";

const MIN_RICH_WIDTH = 160;

function collisionOptions(state: MiddlewareState, boundaryOf?: (reference: Element) => Element | null) {
  const reference = state.elements.reference;
  const boundary = boundaryOf && reference instanceof Element ? boundaryOf(reference) : null;
  return boundary ? { padding: 8, boundary } : { padding: 8 };
}

const CARD_CLASS =
  "pointer-events-none max-w-[320px] rounded-os-card border border-os-container/60 bg-os-card p-4 text-sm text-os-fg shadow-[0_16px_40px_var(--color-os-shadow)]";

const VARIANT_CLASS = { label: LABEL_CLASS, rich: RICH_CLASS, card: CARD_CLASS } as const;

export const Tooltip = forwardRef<
  HTMLElement,
  {
    /** The tip text/markup. `null`/`""` renders the trigger with no tooltip. */
    content: ReactNode;
    /** A single focusable trigger element (a button, a span, a pill…). */
    children: ReactElement;
    placement?: Placement;
    variant?: keyof typeof VARIANT_CLASS;
    /** Hover open delay, ms. Focus opens immediately. */
    delay?: number;
    disabled?: boolean;
    className?: string;
    /** A tap opens and closes it, for a tip that explains instead of naming a button that does something. */
    openOnTap?: boolean;
    /** The element a rich tip must stay inside (a side panel), found from its trigger. Defaults to the viewport. */
    collisionBoundary?: (reference: Element) => Element | null;
    /** Placements to try, in order, when `placement` has no room on its side. */
    fallbackPlacements?: Placement[];
  }
>(function Tooltip(
  {
    content,
    children,
    placement = "top",
    variant = "label",
    delay = 250,
    disabled = false,
    className,
    openOnTap = false,
    collisionBoundary,
    fallbackPlacements,
    // A parent floating primitive (Popover/Menu) that uses this Tooltip as its
    // `trigger` clones us with a ref + reference props (onClick, aria-expanded…).
    // Capture and forward them to the real child button — otherwise the parent's
    // open handler never lands on the button and it can't open.
    ...rest
  },
  forwardedRef,
) {
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  // Set when another tip opens while this one is still fading out: it goes at once.
  const [cutShort, setCutShort] = useState(false);
  // Joins `fading` the instant this tip is told to close, not after React has
  // rendered the close: moving from one cell to the next, the leave and the enter
  // run in one batch, so a late registration would miss the tip that is leaving.
  const cut = useRef(() => {
    setInstant(true);
    setCutShort(true);
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  useEffect(() => {
    if (!open) return;
    openTips += 1;
    return () => {
      openTips -= 1;
      lastClosedAt = Date.now();
    };
  }, [open]);
  useEffect(() => {
    if (!open || variant !== "card") return;
    // Instant, not faded: a card that is leaving must not share the screen with the one arriving.
    const close = () => {
      setInstant(true);
      setOpen(false);
    };
    for (const other of openCards) other();
    openCards.add(close);
    return () => {
      openCards.delete(close);
    };
  }, [open, variant]);
  // Switched off while open (a note card took over): close at once, don't just hide.
  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);
  useEffect(() => {
    if (open) setCutShort(false);
  }, [open]);

  const onOpenChange = (next: boolean, _event?: Event, reason?: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!next) {
      setInstant(openTips > 1);
      setOpen(false);
      fading.add(cut.current);
      return;
    }
    fading.delete(cut.current);
    const warm = openTips > 0 || Date.now() - lastClosedAt < WARM_MS;
    setInstant(warm);
    if (warm) for (const other of fading) other();
    if (reason === "hover" && delay > 0 && !warm) {
      timer.current = setTimeout(() => setOpen(true), delay);
      return;
    }
    setOpen(true);
  };

  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange,
    placement,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      flip((state) =>
        fallbackPlacements
          ? // shift keeps the cross axis inside, so only the side's own room decides.
            { ...collisionOptions(state, collisionBoundary), fallbackPlacements, crossAxis: false }
          : { padding: 8 },
      ),
      shift((state) => collisionOptions(state, collisionBoundary)),
      ...(variant === "rich"
        ? [
            size((state) => ({
              ...collisionOptions(state, collisionBoundary),
              apply({ availableWidth, elements }) {
                elements.floating.style.maxWidth = `${Math.max(MIN_RICH_WIDTH, Math.floor(availableWidth))}px`;
              },
            })),
          ]
        : []),
    ],
  });

  const hover = useHover(context, {
    enabled: !disabled,
    mouseOnly: true,
    move: false,
    // rich tips are hoverable so the reader can move onto them; a safe polygon
    // keeps the tip open while the cursor travels the gap. Label and card tips
    // are only looked at, so they close the moment the pointer leaves.
    handleClose: variant === "rich" ? safePolygon() : null,
  });
  const focus = useFocus(context, { enabled: !disabled });
  const tap = useClick(context, { enabled: openOnTap, ignoreMouse: true });
  // A label tip is only the control's name, so Escape also reaches whatever
  // holds the control (a dialog closes on the first press, not the second).
  const dismiss = useDismiss(context, { bubbles: { escapeKey: variant === "label" } });
  const role = useRole(context, { role: "tooltip" });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, tap, dismiss, role]);

  const { isMounted, styles: transitionStyles } = useTransitionStyles(context, {
    duration: instant ? 0 : 120,
    initial: { opacity: 0, transform: "scale(0.97)" },
  });
  // Gone from the screen (or unmounted): nothing left to cut.
  useEffect(() => {
    const mine = cut.current;
    if (!isMounted) fading.delete(mine);
    return () => {
      if (!isMounted) fading.delete(mine);
    };
  }, [isMounted]);
  useEffect(() => {
    const mine = cut.current;
    return () => {
      fading.delete(mine);
    };
  }, []);

  const childRef = (children as { ref?: unknown }).ref ?? (children.props as { ref?: unknown }).ref;
  const ref = useMergeRefs([refs.setReference, forwardedRef as never, childRef as never]);
  const trigger = isValidElement(children)
    ? cloneElement(children, {
        // Merge our own reference props (hover/focus) with any injected by a
        // parent floating primitive so both sets of handlers reach the button.
        ...getReferenceProps({
          ...(children.props as Record<string, unknown>),
          ...(rest as Record<string, unknown>),
        }),
        // Last: in React 19 `ref` is an ordinary prop, so the child's own
        // (often null, e.g. IconButton's unforwarded ref) would otherwise
        // replace the merged one and leave the tooltip with no anchor.
        ref,
      } as Record<string, unknown>)
    : children;

  const hasContent = content !== null && content !== undefined && content !== "";

  return (
    <>
      {trigger}
      {!disabled && hasContent && isMounted && !cutShort && (
        <FloatingPortal>
          {/* Outer node owns positioning (floating-ui writes a translate
              transform here); inner node owns the open/close animation — keep
              them separate so the fade/scale transform can't clobber the
              positioning transform (which would drop the tip to 0,0). */}
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            {...getFloatingProps()}
            className={cn(Z.tooltip, variant !== "rich" && "pointer-events-none")}
          >
            <div
              style={transitionStyles}
              className={cn(VARIANT_CLASS[variant], className)}
            >
              {content}
            </div>
          </div>
        </FloatingPortal>
      )}
    </>
  );
});

// A muted ⓘ that reveals a `rich` tooltip — the affordance for explaining a
// jargon term or a process next to its label ("Essentiality ⓘ"). Renders as a
// real button so it's keyboard-reachable and tappable on touch.
export function InfoTip({
  content,
  placement = "top",
  className,
  iconClassName,
  label = "More information",
}: {
  content: ReactNode;
  placement?: Placement;
  className?: string;
  iconClassName?: string;
  /** Accessible name for the trigger. */
  label?: string;
}) {
  return (
    <Tooltip content={content} placement={placement} variant="rich" openOnTap>
      <button
        type="button"
        aria-label={label}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-md align-middle text-os-muted transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          TOUCH_HIT_AREA,
          className,
        )}
      >
        <Info className={cn("size-icon-sm", iconClassName)} aria-hidden />
      </button>
    </Tooltip>
  );
}
