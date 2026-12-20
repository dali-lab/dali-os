import { useMemo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "~/lib/cn";
import { HoverCard } from "./HoverCard";
import { LABEL_COLUMN_PX, columnStarts, placeBar, placeDay, totalWeight, type TimelineColumn } from "./layout";
import { NO_OFFERING_ROW, type OfferingRow } from "./offerings";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

const ROW_H = 44;
const HEADER_H = 52;
const ACCENT = "var(--area,var(--color-os-accent))";

export type OfferingTimelineProps = {
  columns: TimelineColumn[];
  rows: OfferingRow[];
  todayMs: number;
  onSelect: (offeringId: string) => void;
  emptyText: string;
};

export function OfferingTimeline({ columns, rows, todayMs, onSelect, emptyText }: OfferingTimelineProps) {
  const total = totalWeight(columns);
  const starts = useMemo(() => columnStarts(columns), [columns]);
  const todayFrac = placeDay(columns, todayMs);

  if (columns.length === 0) {
    return <EmptyState art="term-columns" title="No timeline for this year yet">{emptyText}</EmptyState>;
  }

  return (
    <div data-timeline="offerings" className="flex w-full min-w-0 overflow-x-auto text-sm">
      <div className="shrink-0" style={{ width: LABEL_COLUMN_PX }}>
        <div style={{ height: HEADER_H }} />
        {rows.map((row) => {
          const label = (
            <button
              type="button"
              data-label={row.id}
              aria-disabled={row.id === NO_OFFERING_ROW || undefined}
              onClick={() => row.id !== NO_OFFERING_ROW && onSelect(row.id)}
              style={{ height: ROW_H }}
              className={cn(
                "flex w-full min-w-0 flex-col justify-center border-t border-border/60 pr-2 text-left",
                row.id !== NO_OFFERING_ROW && "hover:bg-muted/40",
                row.muted && "opacity-60",
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-medium text-foreground">{row.title}</span>
                {row.draft && (
                  <span className="shrink-0 rounded-full border border-dashed border-border px-1.5 text-[10px] font-medium text-muted-foreground">
                    Draft
                  </span>
                )}
              </span>
              <span className="truncate text-xs text-muted-foreground">{row.subtitle}</span>
            </button>
          );
          return (
            <HoverCard key={row.id} model={row.hover}>
              {label}
            </HoverCard>
          );
        })}
      </div>

      <div className="relative isolate min-w-[480px] flex-1">
        <div style={{ height: HEADER_H }} className="flex">
          {columns.map((c) => (
            <div
              key={c.key}
              data-column={c.key}
              data-current={c.current ? "1" : undefined}
              style={{ flexGrow: c.weight, flexBasis: 0 }}
              className={cn(
                "min-w-0 border-l border-border px-1 pb-1.5 pt-1 text-center text-xs",
                c.current ? "bg-os-accent/15 font-semibold text-foreground" : "text-muted-foreground",
                c.muted && "opacity-60",
              )}
            >
              <span className="block truncate">{c.label}</span>
              {c.caption && <span className="block truncate text-[10px] font-normal">{c.caption}</span>}
            </div>
          ))}
        </div>

        {rows.map((row) => {
          const placement = row.bar && row.startMs !== null && row.endMs !== null ? placeBar(columns, row.startMs, row.endMs) : null;
          const dots = row.dots
            .map((d) => ({ ...d, at: placeDay(columns, d.dateMs) }))
            .filter((d): d is typeof d & { at: number } => d.at !== null);
          return (
            <div key={row.id} data-row={row.id} style={{ height: ROW_H }} className="relative border-t border-border/60">
              {placement && (
                <HoverCard model={row.hover}>
                  <button
                    type="button"
                    data-bar={row.id}
                    aria-label={row.title}
                    onClick={() => onSelect(row.id)}
                    style={{ left: `${placement.left * 100}%`, width: `${placement.width * 100}%` }}
                    className={cn(
                      "absolute top-1/2 z-[1] flex h-3 -translate-y-1/2 items-center rounded-full border border-[var(--area,var(--color-os-accent))]",
                      row.draft ? "border-dashed bg-transparent" : "bg-[var(--area,var(--color-os-accent))]/20",
                      row.muted && "opacity-50",
                    )}
                  >
                    {placement.clippedStart && <ChevronLeft aria-hidden className="h-3 w-3 shrink-0" />}
                    {placement.clippedEnd && <ChevronRight aria-hidden className="ml-auto h-3 w-3 shrink-0" />}
                  </button>
                </HoverCard>
              )}
              {dots.map((d) => (
                <span
                  key={d.dateMs}
                  data-dot={d.held ? "held" : "upcoming"}
                  title={d.label}
                  role="img"
                  aria-label={`${d.held ? "Held" : "Upcoming"}: ${d.label}`}
                  style={{ left: `${d.at * 100}%`, ...(d.held ? { background: ACCENT } : {}), borderColor: ACCENT }}
                  className={cn(
                    "absolute top-1/2 z-[2] h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2",
                    !d.held && "bg-os-card",
                    row.muted && "opacity-50",
                  )}
                />
              ))}
              {!placement && dots.length === 0 && row.id !== NO_OFFERING_ROW && (
                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  {row.startMs === null ? "Not scheduled" : "Not in this view"}
                </span>
              )}
            </div>
          );
        })}

        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-0" style={{ top: HEADER_H }}>
          {columns.map((c, i) => (
            <span
              key={c.key}
              className="absolute inset-y-0 border-l border-border/50"
              style={{ left: `${(starts[i]! / total) * 100}%`, width: `${(c.weight / total) * 100}%` }}
            />
          ))}
          {todayFrac !== null && (
            <span data-today className="absolute inset-y-0 w-px bg-os-accent" style={{ left: `${todayFrac * 100}%` }} />
          )}
        </div>
      </div>
    </div>
  );
}
