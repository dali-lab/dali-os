import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement, type Ref, type RefObject } from "react";
import { Link, useLocation } from "react-router";
import { Check, TriangleAlert, type LucideIcon } from "lucide-react";
import { Tooltip } from "./floating/Tooltip";
import { cn } from "~/lib/cn";

/** Where a tab stands in a row that is a sequence of phases. */
export type TabMark = "done" | "overdue" | "current";

type TabBase = {
  label: string;
  active?: boolean;
  /** Plain text after the label. Zero is left off. */
  count?: number;
  /** Amber count, for a tab whose number is work to do. */
  countTone?: "warning";
  mark?: TabMark;
};

/** A tab in a page's own row: a link with an icon. `useTabHref` builds the address. */
export type TabItem = TabBase & {
  icon: LucideIcon;
  href: string;
  onClick?: undefined;
  /** Settings only: the label becomes the tooltip and the accessible name. */
  iconOnly?: boolean;
};
/** A tab in a panel or dialog, which has none. */
export type PanelTabItem = TabBase & { icon?: undefined; iconOnly?: undefined; href?: string; onClick?: () => void };

export type TabsProps = {
  label?: string;
  className?: string;
  /** Fill the container, tabs sharing the width equally. */
  stretch?: boolean;
  /** Off when the row around the tabs draws the line itself. */
  line?: boolean;
  /** Load a link tab's page as the pointer nears it. */
  prefetch?: "intent";
} & ({ size?: "md"; items: TabItem[] } | { size: "sm"; items: PanelTabItem[] });

type OverflowEdges = { start: boolean; end: boolean };

const EDGE_FADE = "24px";
const OPEN_TAB = "[aria-selected='true'], [aria-current='page']";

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
    const reveal = () => {
      const max = maxScroll();
      const el = track.querySelector<HTMLElement>(OPEN_TAB);
      if (max > 0 && el && el.offsetWidth > 0) {
        const left = el.offsetLeft;
        const right = left + el.offsetWidth;
        if (left < track.scrollLeft || right > track.scrollLeft + track.clientWidth) {
          track.scrollLeft = Math.max(0, Math.min(max, left - (track.clientWidth - el.offsetWidth) / 2));
        }
      }
      update();
    };
    reveal();
    track.addEventListener("scroll", update, { passive: true });
    if (typeof ResizeObserver === "undefined") return () => track.removeEventListener("scroll", update);
    const ro = new ResizeObserver(reveal);
    ro.observe(track);
    return () => {
      track.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [trackRef, layoutKey, activeKey]);
  return edges;
}

const MARKS: Record<TabMark, { text: string; className: string; icon?: LucideIcon }> = {
  done: { text: "Done", className: "text-os-green", icon: Check },
  overdue: { text: "Overdue", className: "text-os-amber", icon: TriangleAlert },
  current: { text: "Current", className: "bg-[var(--os-accent-ink)]" },
};

function PhaseMark({ mark }: { mark: TabMark }) {
  const { text, className, icon: Icon } = MARKS[mark];
  return (
    <span data-mark={mark} className="inline-flex shrink-0 items-center">
      {Icon ? (
        <Icon className={cn("size-icon-sm", className)} aria-hidden />
      ) : (
        <span className={cn("h-1.5 w-1.5 rounded-full", className)} aria-hidden />
      )}
      <span className="sr-only"> {text}</span>
    </span>
  );
}

function TabContent({ item }: { item: TabItem | PanelTabItem }) {
  const Icon = item.icon;
  return (
    <>
      {Icon && (
        <Icon className={cn("size-icon shrink-0", item.active ? "text-[var(--os-accent-ink)]" : "text-muted-foreground")} aria-hidden />
      )}
      {/* The hidden bold copy holds the width, so opening a tab doesn't shift its neighbours. */}
      {!item.iconOnly && (
        <span
          data-label={item.label}
          className="inline-grid after:invisible after:h-0 after:overflow-hidden after:font-bold after:content-[attr(data-label)]"
        >
          {item.label}
        </span>
      )}
      {!!item.count && (
        <span
          className={cn(
            "text-xs font-medium tabular-nums",
            item.countTone === "warning" ? "text-os-amber" : item.active ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {item.count}
        </span>
      )}
      {item.mark && <PhaseMark mark={item.mark} />}
    </>
  );
}

function tabClass(item: TabItem | PanelTabItem, size: "sm" | "md", stretch: boolean) {
  return cn(
    "relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-lg text-sm transition-colors touch:h-[40px]",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    size === "md" ? "h-[38px]" : "h-[34px]",
    item.iconOnly ? "justify-center px-[11px] touch:min-w-[40px]" : item.icon ? "pl-[11px] pr-[13px]" : "px-[13px]",
    stretch && "flex-1 justify-center",
    item.active
      ? "bg-os-tab font-bold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[var(--os-accent-ink)]"
      : "font-medium text-muted-foreground hover:bg-os-tab-hover",
  );
}

function withName(item: TabItem | PanelTabItem, tab: ReactElement) {
  return item.iconOnly ? (
    <Tooltip key={item.label} content={item.label} placement="bottom">
      {tab}
    </Tooltip>
  ) : (
    tab
  );
}

function TabLink({
  item,
  className,
  prefetch,
  onKeyDown,
  ref,
  ...rest
}: {
  item: TabItem | PanelTabItem;
  className: string;
  prefetch?: "intent";
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
  ref?: Ref<HTMLAnchorElement>;
}) {
  const { pathname } = useLocation();
  const samePage = item.href!.split("?")[0] === pathname || item.href!.startsWith("?");
  return (
    <Link
      {...rest}
      ref={ref}
      to={item.href!}
      prefetch={prefetch}
      preventScrollReset={samePage}
      aria-label={item.iconOnly ? item.label : undefined}
      aria-current={item.active ? "page" : undefined}
      onKeyDown={onKeyDown}
      className={className}
    >
      <TabContent item={item} />
    </Link>
  );
}

/** Opens different content: a page's sections, or a panel's at `size="sm"`. A
 *  page's tabs are links; a panel's are ARIA tabs. The arrow keys, Home and End
 *  move along both. For the same things shown another way, use Segmented. */
export function Tabs(props: TabsProps) {
  const { label = "Section", className, stretch = false, line = true, prefetch, size = "md" } = props;
  const items: (TabItem | PanelTabItem)[] = props.items;
  const refs = useRef<(HTMLElement | null)[]>([]);
  const trackRef = useRef<HTMLElement | null>(null);
  const activeKey = items.find((i) => i.active)?.label;
  const linkStrip = items.length > 0 && items.every((i) => i.href);
  const edges = useTrackOverflow(trackRef, activeKey, `${linkStrip ? "nav" : "tabs"}:${items.map((i) => i.label).join("|")}`);
  const trackProps = {
    "aria-label": label,
    "data-overflow-start": edges.start || undefined,
    "data-overflow-end": edges.end || undefined,
    style: edgeMask(edges),
    className: cn(
      "relative flex items-end gap-1 overflow-x-auto no-scrollbar [mask-image:var(--os-edge-mask,none)]",
      stretch ? "w-full" : "max-w-full",
    ),
  };
  const setTrack = (el: HTMLElement | null) => {
    trackRef.current = el;
  };

  function onKeyDown(e: KeyboardEvent<HTMLElement>, index: number) {
    const last = items.length - 1;
    if (last === 0) return;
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
    if (!linkStrip) items[next].onClick?.();
  }

  const activeIndex = items.findIndex((i) => i.active);
  const tabbable = activeIndex === -1 ? 0 : activeIndex;

  const strip = linkStrip ? (
    <nav ref={setTrack} {...trackProps}>
      {items.map((item, i) => withName(item,
        <TabLink
          key={item.label}
          ref={(el) => {
            refs.current[i] = el;
          }}
          item={item}
          prefetch={prefetch}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={tabClass(item, size, stretch)}
        />
      ))}
    </nav>
  ) : (
    <div ref={setTrack} role="tablist" {...trackProps}>
      {items.map((item, i) => withName(item,
        <button
          key={item.label}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="tab"
          aria-label={item.iconOnly ? item.label : undefined}
          aria-selected={item.active ?? false}
          tabIndex={i === tabbable ? 0 : -1}
          onClick={item.onClick}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={tabClass(item, size, stretch)}
        >
          <TabContent item={item} />
        </button>
      ))}
    </div>
  );

  return (
    <div
      className={cn(
        "min-w-0",
        line && "relative w-full before:absolute before:inset-x-0 before:bottom-0 before:h-px before:bg-muted",
        className,
      )}
    >
      {strip}
    </div>
  );
}
