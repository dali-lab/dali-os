import {
  cloneElement,
  forwardRef,
  isValidElement,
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
// Two dresses from one component:
//  • "label" — a compact dark chip for naming an icon-only control ("Delete").
//    Single line, never wraps, no pointer events.
//  • "rich"  — a card-surface panel that WRAPS to ~260px for a sentence or two
//    of explanatory copy (jargon definitions, "why is this disabled"). Hoverable
//    (safePolygon) so the reader can move onto it and select text.
//
// Opens on hover (after `delay`) and on keyboard focus; dismisses on Escape.
// `role="tooltip"` wires the accessible description automatically.

const LABEL_CLASS =
  "pointer-events-none whitespace-nowrap rounded-lg bg-foreground px-2 py-1 text-xs font-medium text-background shadow-[0_8px_24px_var(--color-os-shadow)]";

const RICH_CLASS =
  "max-w-[260px] rounded-os-item border border-os-container bg-os-raised px-3 py-2 text-xs leading-relaxed text-foreground shadow-[0_16px_40px_var(--color-os-shadow)]";

const MIN_RICH_WIDTH = 160;

function collisionOptions(state: MiddlewareState, boundaryOf?: (reference: Element) => Element | null) {
  const reference = state.elements.reference;
  const boundary = boundaryOf && reference instanceof Element ? boundaryOf(reference) : null;
  return boundary ? { padding: 8, boundary } : { padding: 8 };
}

export const Tooltip = forwardRef<
  HTMLElement,
  {
    /** The tip text/markup. `null`/`""` renders the trigger with no tooltip. */
    content: ReactNode;
    /** A single focusable trigger element (a button, a span, a pill…). */
    children: ReactElement;
    placement?: Placement;
    variant?: "label" | "rich";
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

  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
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
    mouseOnly: true,
    move: false,
    delay: { open: delay, close: 0 },
    // rich tips are hoverable so the reader can move onto them; a safe polygon
    // keeps the tip open while the cursor travels the gap.
    handleClose: variant === "rich" ? safePolygon() : null,
  });
  const focus = useFocus(context);
  const dismiss = useDismiss(context);
  const tap = useClick(context, { enabled: openOnTap, ignoreMouse: true });
  const role = useRole(context, { role: "tooltip" });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, tap, dismiss, role]);

  const { isMounted, styles: transitionStyles } = useTransitionStyles(context, {
    duration: 120,
    initial: { opacity: 0, transform: "scale(0.97)" },
  });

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
              className={cn(variant === "rich" ? RICH_CLASS : LABEL_CLASS, className)}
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
