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
} from "@floating-ui/react";
import { Info } from "lucide-react";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";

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

const RICH_CLASS =
  "max-w-[260px] rounded-os-item border border-os-container bg-os-card px-3 py-2 text-xs leading-relaxed text-foreground shadow-[0_16px_40px_var(--color-os-shadow)]";

const CARD_CLASS =
  "max-w-[320px] rounded-os-card border border-os-container/60 bg-os-card p-4 text-sm text-os-fg shadow-[0_16px_40px_var(--color-os-shadow)]";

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
    /** Also open on a touch tap, for tips on a non-interactive trigger that a
     *  phone would otherwise never show. */
    openOnTap?: boolean;
    className?: string;
  }
>(function Tooltip(
  {
    content,
    children,
    placement = "top",
    variant = "label",
    delay = 250,
    disabled = false,
    openOnTap = false,
    className,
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

  const onOpenChange = (next: boolean, _event?: Event, reason?: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!next) {
      setInstant(openTips > 1);
      setOpen(false);
      return;
    }
    const warm = openTips > 0 || Date.now() - lastClosedAt < WARM_MS;
    setInstant(warm);
    if (warm) for (const cut of fading) cut();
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
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
  });

  const hover = useHover(context, {
    move: false,
    // rich tips are hoverable so the reader can move onto them; a safe polygon
    // keeps the tip open while the cursor travels the gap.
    handleClose: variant === "label" ? null : safePolygon(),
  });
  const focus = useFocus(context);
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
  useEffect(() => {
    if (open || !isMounted) return;
    const cut = () => setInstant(true);
    fading.add(cut);
    return () => {
      fading.delete(cut);
    };
  }, [open, isMounted]);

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
      {!disabled && hasContent && isMounted && (
        <FloatingPortal>
          {/* Outer node owns positioning (floating-ui writes a translate
              transform here); inner node owns the open/close animation — keep
              them separate so the fade/scale transform can't clobber the
              positioning transform (which would drop the tip to 0,0). */}
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            {...getFloatingProps()}
            className={cn(Z.tooltip, variant === "label" && "pointer-events-none")}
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
    <Tooltip content={content} placement={placement} variant="rich">
      <button
        type="button"
        aria-label={label}
        className={cn(
          "inline-flex shrink-0 items-center justify-center align-middle text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none",
          className,
        )}
      >
        <Info className={cn("h-3.5 w-3.5", iconClassName)} aria-hidden />
      </button>
    </Tooltip>
  );
}
