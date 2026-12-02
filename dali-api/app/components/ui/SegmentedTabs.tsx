import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router";
import type { LucideIcon } from "lucide-react";
import { cn } from "~/lib/cn";

// The island, the one dali.os switcher: a recessed os-well track with a raised
// thumb on the open tab. Page nav (PageTabRow) and in-section switchers (calendar
// views, settings sections) wear the same dress. Tabs that are routes pass an
// href and render as real links; the rest are ARIA tabs with arrow-key nav.
// The raised thumb is one shared element that slides to the open tab; until
// it has measured (SSR, first paint), the open tab paints its own thumb.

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

const THUMB_SKIN = "rounded-[8px] bg-os-bg shadow-[0_0_0_1px_var(--color-os-container),0_1px_3px_var(--color-os-shadow)]";

function osSegmentedTrackClass(size: SegmentedSize) {
  return cn(
    "relative inline-flex w-fit max-w-full items-center gap-0.5 overflow-x-auto no-scrollbar rounded-[10px] bg-os-well p-0.5",
    size === "md" && "shrink-0",
  );
}

function osSegmentedItemClass(active: boolean, size: SegmentedSize, hasThumb: boolean) {
  return cn(
    "relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium transition-colors",
    size === "sm" && "px-3 py-1 text-xs",
    size === "toolbar" && "h-[30px] px-3.5 text-sm",
    size === "md" && "h-[30px] px-[14px] text-sm",
    active ? cn("text-foreground", !hasThumb && THUMB_SKIN) : "text-os-grey hover:text-foreground",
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
            active ? "bg-os-accent text-os-bg" : "bg-os-card text-os-grey",
          )}
        >
          {count}
        </span>
      )}
    </>
  );
}

type ThumbRect = { left: number; top: number; width: number; height: number };

/** Follows the active item: measures it against the track and keeps up with resizes. */
function useSlidingThumb(activeIndex: number, signature: string) {
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const [thumb, setThumb] = useState<ThumbRect | null>(null);

  useLayoutEffect(() => {
    const el = activeIndex >= 0 ? itemRefs.current[activeIndex] : null;
    if (!el || el.offsetWidth === 0) {
      setThumb(null);
      return;
    }
    const measure = () =>
      setThumb({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [activeIndex, signature]);

  return { itemRefs, thumb };
}

function Thumb({ rect }: { rect: ThumbRect | null }) {
  if (!rect) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute",
        THUMB_SKIN,
        "motion-safe:transition-[left,top,width,height] motion-safe:duration-200 motion-safe:ease-out",
      )}
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
    />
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
  const activeIndex = items.findIndex((i) => i.active);
  const signature = `${items.map((i) => `${i.label}:${i.count ?? ""}`).join("|")}|${size}|${stretch}`;
  const { itemRefs, thumb } = useSlidingThumb(activeIndex, signature);
  const track = cn(osSegmentedTrackClass(size), stretch && "w-full", className);
  const itemClass = (item: SegmentedTab) =>
    cn(osSegmentedItemClass(!!item.active, size, thumb !== null), stretch && "flex-1 justify-center");
  const content = (item: SegmentedTab) => (
    <SubtabLabel label={item.label} icon={item.icon} count={item.count} active={item.active} />
  );

  if (items.length > 0 && items.every((i) => i.href)) {
    return (
      <nav className={track} aria-label={label}>
        <Thumb rect={thumb} />
        {items.map((item, i) => (
          <Link
            key={item.label}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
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
    itemRefs.current[next]?.focus();
    items[next].onClick?.();
  }

  return (
    <div className={track} role="tablist" aria-label={label}>
      <Thumb rect={thumb} />
      {items.map((item, i) => (
        <button
          key={item.label}
          ref={(el) => {
            itemRefs.current[i] = el;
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
