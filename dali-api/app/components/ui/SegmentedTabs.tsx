import { useRef, type KeyboardEvent, type ReactNode } from "react";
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
  /** A small marker after the label, such as a status dot. */
  badge?: ReactNode;
  /** The tab's id and the id of the panel it shows, so the two are linked. */
  id?: string;
  controls?: string;
};

/** "sm" is the switcher at rail width — same island, one size down, for places
 *  that can't spare 44px of height (the calendar's left rail). "toolbar" sits
 *  between the two: md's text, trimmed to the h-9 of the search field and
 *  filter pills it shares a controls row with. */
export type SegmentedSize = "sm" | "toolbar" | "md";

/** "pill" is the member profile's page nav: a white rounded-full track with a
 *  solid ink thumb, drawn larger than the island. */
export type SegmentedVariant = "island" | "pill";

function osSegmentedTrackClass(size: SegmentedSize, variant: SegmentedVariant = "island") {
  if (variant === "pill")
    return "inline-flex w-fit max-w-full shrink-0 items-center gap-1 overflow-x-auto no-scrollbar os-scroll-fade-x rounded-full border-2 border-os-container bg-os-bg p-1";
  return cn(
    "inline-flex w-fit max-w-full items-center gap-0.5 overflow-x-auto no-scrollbar rounded-[10px] bg-os-well p-0.5",
    size === "md" && "shrink-0",
  );
}

function osSegmentedItemClass(active: boolean, size: SegmentedSize, variant: SegmentedVariant = "island") {
  if (variant === "pill")
    return cn(
      "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3 py-2 text-[15px] leading-5 transition-colors min-[360px]:px-4",
      active ? "bg-foreground font-extrabold text-os-bg" : "font-semibold text-os-grey hover:text-foreground",
    );
  return cn(
    "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium transition-colors",
    size === "sm" && "px-3 py-1 text-xs",
    size === "toolbar" && "h-[30px] px-3.5 text-sm",
    size === "md" && "h-[30px] px-[14px] text-sm",
    active
      ? "bg-os-bg text-foreground shadow-[0_0_0_1px_var(--color-os-container),0_1px_3px_var(--color-os-shadow)]"
      : "text-os-grey hover:text-foreground",
  );
}

function SubtabLabel({
  label,
  icon: Icon,
  count,
  badge,
  active,
  reserveBold,
}: {
  label: string;
  icon?: LucideIcon;
  count?: number;
  badge?: ReactNode;
  active?: boolean;
  /** Size the label to its extrabold width so selecting a tab doesn't nudge its neighbors. */
  reserveBold?: boolean;
}) {
  return (
    <>
      {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden />}
      {reserveBold ? (
        <span
          data-label={label}
          className="inline-flex flex-col items-center after:invisible after:h-0 after:overflow-hidden after:font-extrabold after:content-[attr(data-label)]"
        >
          {label}
        </span>
      ) : (
        label
      )}
      {badge}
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

export function SegmentedTabButtons({
  items,
  label = "Section",
  className,
  stretch = false,
  size = "md",
  variant = "island",
}: {
  items: SegmentedTab[];
  label?: string;
  className?: string;
  /** Fill the container, segments sharing the width equally. */
  stretch?: boolean;
  size?: SegmentedSize;
  variant?: SegmentedVariant;
}) {
  const refs = useRef<(HTMLElement | null)[]>([]);
  const track = cn(osSegmentedTrackClass(size, variant), stretch && "w-full", className);
  const itemClass = (item: SegmentedTab) =>
    cn(osSegmentedItemClass(!!item.active, size, variant), stretch && "flex-1 justify-center");
  const content = (item: SegmentedTab) => (
    <SubtabLabel
      label={item.label}
      icon={item.icon}
      count={item.count}
      badge={item.badge}
      active={item.active}
      reserveBold={variant === "pill"}
    />
  );

  if (items.length > 0 && items.every((i) => i.href)) {
    return (
      <nav className={track} aria-label={label}>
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
    <div className={track} role="tablist" aria-label={label}>
      {items.map((item, i) => (
        <button
          key={item.label}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="tab"
          id={item.id}
          aria-controls={item.controls}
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
