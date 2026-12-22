import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { Link } from "react-router";
import type { LucideIcon } from "lucide-react";
import { cn } from "~/lib/cn";

// The island, the one dali.os switcher: a recessed os-well track with a raised
// thumb on the open tab. Page nav (PageTabRow) and in-section switchers (calendar
// views, settings sections) wear the same dress. Tabs that are routes pass an
// href and render as real links; the rest are ARIA tabs with arrow-key nav.

export type SegmentedTab = {
  label: string;
  active?: boolean;
  onClick?: () => void;
  /** Makes the tab a real link, so cmd-click opens a new browser tab. */
  href?: string;
  icon?: LucideIcon;
  count?: number;
};

/** "sm" is the switcher at rail width — same island, one size down, for places
 *  that can't spare 44px of height (the calendar's left rail). "toolbar" sits
 *  between the two: md's text, trimmed to the h-9 of the search field and
 *  filter pills it shares a controls row with. */
export type SegmentedSize = "sm" | "toolbar" | "md";

function osSegmentedTrackClass(size: SegmentedSize) {
  return cn(
    "relative inline-flex w-fit max-w-full items-center gap-0.5 overflow-x-auto no-scrollbar rounded-sm bg-os-well p-0.5 [mask-image:var(--os-edge-mask,none)]",
    size === "md" && "shrink-0",
  );
}

/** Measures the active tab so a single thumb can slide to it. Null where
 *  layout isn't measurable (jsdom, display:none); the active tab then paints
 *  its own plate. */
function useSegmentedThumb(activeKey: string | undefined) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const measure = () => {
      const el = track.querySelector<HTMLElement>("[aria-selected='true'], [aria-current='page']");
      if (!el || el.offsetWidth === 0) {
        setThumb(null);
        return;
      }
      setThumb({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    return () => ro.disconnect();
  }, [activeKey]);
  return { trackRef, thumb };
}

type OverflowEdges = { start: boolean; end: boolean };

const EDGE_FADE = "24px";

function edgeMask({ start, end }: OverflowEdges) {
  if (!start && !end) return undefined;
  const from = start ? `transparent, #000 ${EDGE_FADE}` : "#000, #000";
  const to = end ? `#000 calc(100% - ${EDGE_FADE}), transparent` : "#000, #000";
  return { "--os-edge-mask": `linear-gradient(to right, ${from}, ${to})` } as CSSProperties;
}

function useTrackOverflow(
  trackRef: RefObject<HTMLElement | null>,
  activeKey: string | undefined,
  layoutKey: string,
) {
  const [edges, setEdges] = useState<OverflowEdges>({ start: false, end: false });
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    // A sliding thumb can briefly extend past the last item after a resize.
    // In that case scrollWidth alone leaves a stale fade over the active tab.
    const maxScroll = () => {
      const last = track.lastElementChild as HTMLElement | null;
      if (!last || last.offsetLeft + last.offsetWidth <= track.clientWidth) return 0;
      return track.scrollWidth - track.clientWidth;
    };
    const update = () => {
      const max = maxScroll();
      const next = { start: max > 1 && track.scrollLeft > 1, end: max > 1 && track.scrollLeft < max - 1 };
      setEdges((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
    };
    // Only reveal the selection on layout or tab changes. A user scrolling
    // the strip to explore other tabs should stay where they scrolled.
    const measure = () => {
      const max = maxScroll();
      const el = track.querySelector<HTMLElement>("[aria-selected='true'], [aria-current='page']");
      if (max > 0 && el && el.offsetWidth > 0) {
        const left = el.offsetLeft;
        const right = left + el.offsetWidth;
        if (left < track.scrollLeft || right > track.scrollLeft + track.clientWidth) {
          track.scrollLeft = Math.max(0, Math.min(max, left - (track.clientWidth - el.offsetWidth) / 2));
        }
      }
      update();
    };
    measure();
    track.addEventListener("scroll", update, { passive: true });
    if (typeof ResizeObserver === "undefined") return () => track.removeEventListener("scroll", update);
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    return () => {
      track.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [trackRef, layoutKey, activeKey]);
  return edges;
}

function SegmentedThumb({ thumb }: { thumb: { left: number; width: number } | null }) {
  if (!thumb) return null;
  return (
    <span
      aria-hidden
      className="absolute top-0.5 bottom-0.5 left-0 rounded-xs bg-os-bg shadow-[0_0_0_1px_var(--color-os-container),0_1px_3px_var(--color-os-shadow)] transition-[transform,width] duration-200 ease-out motion-reduce:transition-none"
      style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }}
    />
  );
}

function osSegmentedItemClass(active: boolean, size: SegmentedSize, hasThumb = false) {
  return cn(
    "relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xs font-medium transition-colors",
    size === "sm" && "px-3 py-1 text-xs touch:min-h-[40px]",
    size === "toolbar" && "h-[30px] px-3.5 text-sm touch:h-[40px]",
    size === "md" && "h-[30px] px-[14px] text-sm touch:h-[40px]",
    active
      ? cn(
          "text-foreground",
          !hasThumb && "bg-os-bg shadow-[0_0_0_1px_var(--color-os-container),0_1px_3px_var(--color-os-shadow)]",
        )
      : "text-os-grey hover:text-foreground",
  );
}

function SubtabLabel({
  label,
  icon: Icon,
  count,
  active,
}: {
  label: string;
  icon?: LucideIcon;
  count?: number;
  active?: boolean;
}) {
  return (
    <>
      {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden />}
      {label}
      {count !== undefined && (
        <span
          className={cn(
            "grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold",
            active ? "bg-os-accent text-os-on-accent" : "bg-os-card text-os-grey",
          )}
        >
          {count}
        </span>
      )}
    </>
  );
}

export function SegmentedTabButtons({
  items,
  label = "Section",
  className,
  stretch = false,
  size = "md",
}: {
  items: SegmentedTab[];
  label?: string;
  className?: string;
  /** Fill the container, segments sharing the width equally. */
  stretch?: boolean;
  size?: SegmentedSize;
}) {
  const refs = useRef<(HTMLElement | null)[]>([]);
  const activeKey = items.find((i) => i.active)?.label;
  const { trackRef, thumb } = useSegmentedThumb(activeKey);
  const linkStrip = items.length > 0 && items.every((i) => i.href);
  const edges = useTrackOverflow(trackRef, activeKey, `${linkStrip ? "nav" : "tabs"}:${items.map((i) => i.label).join("|")}`);
  const trackProps = {
    "data-overflow-start": edges.start || undefined,
    "data-overflow-end": edges.end || undefined,
    style: edgeMask(edges),
  };
  const track = cn(osSegmentedTrackClass(size), stretch && "w-full", className);
  const itemClass = (item: SegmentedTab) =>
    cn(osSegmentedItemClass(!!item.active, size, thumb != null), stretch && "flex-1 justify-center");
  const content = (item: SegmentedTab) => (
    <SubtabLabel label={item.label} icon={item.icon} count={item.count} active={item.active} />
  );

  if (linkStrip) {
    return (
      <nav ref={trackRef} className={track} aria-label={label} {...trackProps}>
        <SegmentedThumb thumb={thumb} />
        {items.map((item) => (
          <Link
            key={item.label}
            to={item.href!}
            aria-current={item.active ? "page" : undefined}
            className={itemClass(item)}
          >
            {content(item)}
          </Link>
        ))}
      </nav>
    );
  }

  const activeIndex = items.findIndex((i) => i.active);
  const tabbable = activeIndex === -1 ? 0 : activeIndex;

  function onKeyDown(e: KeyboardEvent<HTMLElement>, index: number) {
    const last = items.length - 1;
    const next =
      e.key === "ArrowRight"
        ? index === last
          ? 0
          : index + 1
        : e.key === "ArrowLeft"
          ? index === 0
            ? last
            : index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    refs.current[next]?.focus();
    items[next].onClick?.();
  }

  return (
    <div ref={trackRef} className={track} role="tablist" aria-label={label} {...trackProps}>
      <SegmentedThumb thumb={thumb} />
      {items.map((item, i) => (
        <button
          key={item.label}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="tab"
          aria-selected={item.active ?? false}
          tabIndex={i === tabbable ? 0 : -1}
          onClick={item.onClick}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={itemClass(item)}
        >
          {content(item)}
        </button>
      ))}
    </div>
  );
}
