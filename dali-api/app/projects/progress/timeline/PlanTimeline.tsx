import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, MoreHorizontal, Plus } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import { Menu, MenuItem } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { HoverCard } from "./HoverCard";
import type { Audience, HoverModel } from "./hover";
import {
  LABEL_COLUMN_COMPACT_PX,
  LABEL_COLUMN_PX,
  MIN_BAR_LABEL_PX,
  centerScrollLeft,
  gridMinWidth,
  columnStarts,
  dragEdge,
  isCompact,
  placeBar,
  placeDay,
  totalWeight,
  type Span,
  type TimelineColumn,
} from "./layout";
import { MilestoneChip } from "./MilestoneChip";
import { carryLabel, type TimelineMilestone, type TimelineRow } from "./sources";
import { TONE_EDGE, TONE_FILL, TONE_INK } from "./tones";
import { EmptyState, type EmptyStateArt } from "~/components/ui/empty-state/EmptyState";

export type PlanTimelineProps = {
  columns: TimelineColumn[];
  rows: TimelineRow[];
  milestones: TimelineMilestone[];
  todayMs: number;
  audience: Audience;
  selected: { type: string; id: string } | null;
  panelOpen: boolean;
  editable: boolean;
  columnHover: (column: TimelineColumn) => HoverModel;
  onOpen?: (kind: TimelineRow["kind"], id: string) => void;
  onColumnClick?: (column: TimelineColumn) => void;
  onReschedule?: (id: string, span: Span) => void;
  onToggleCheck?: (itemId: string, done: boolean) => void;
  onAddStory?: (epicId: string) => void;
  emptyText: string;
  emptyArt?: EmptyStateArt;
  measuredWidth?: number;
};

const ROW_H = 40;
const STORY_ROW_H = 30;
const MILESTONE_LANE_H = 60;

function useElementWidth(override: number | undefined) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver((entries) => setWidth(entries[0]?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width: override ?? width };
}

type Drag = { id: string; edge: "start" | "end"; span: Span };

export function PlanTimeline(props: PlanTimelineProps) {
  const { columns, rows, milestones, audience, selected, editable } = props;
  const { ref: rootRef, width } = useElementWidth(props.measuredWidth);
  const compact = isCompact(width, props.panelOpen);
  const labelPx = compact ? LABEL_COLUMN_COMPACT_PX : LABEL_COLUMN_PX;
  const minGridPx = gridMinWidth(columns, compact);
  const scrolls = width > 0 && width - labelPx < minGridPx;
  const gridPx = Math.max(scrolls ? minGridPx : 0, width - labelPx);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);

  const total = totalWeight(columns);
  const starts = useMemo(() => columnStarts(columns), [columns]);
  const allTerms = columns.length > 0 && columns.every((c) => c.week === null);
  const showCaptions = allTerms && !compact;
  const headerH = showCaptions ? 52 : 36;
  const todayFrac = placeDay(columns, props.todayMs);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const centeredFor = useRef<string | null>(null);
  const columnsKey = columns.map((c) => c.key).join(",");
  const laneH = milestones.length > 0 ? MILESTONE_LANE_H : 0;

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || !scrolls || centeredFor.current === columnsKey) return;
    const left = centerScrollLeft(columns, gridPx, el.clientWidth, todayFrac);
    if (left === null) return;
    el.scrollLeft = left;
    centeredFor.current = columnsKey;
  }, [columnsKey, scrolls, gridPx, columns, todayFrac]);

  const visible = rows.flatMap((r) => [r, ...(expanded.has(r.id) ? r.children : [])]);

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function fractionAt(clientX: number): number {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return (clientX - rect.left) / rect.width;
  }

  function startDrag(e: ReactPointerEvent, row: TimelineRow, edge: "start" | "end") {
    if (row.startMs === null || row.endMs === null) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const next = { id: row.id, edge, span: { startMs: row.startMs, endMs: row.endMs } };
    dragRef.current = next;
    setDrag(next);
  }

  function moveDrag(e: ReactPointerEvent) {
    const cur = dragRef.current;
    if (!cur) return;
    const span = dragEdge(columns, cur.edge, fractionAt(e.clientX), cur.span);
    if (!span) return;
    const next = { ...cur, span };
    dragRef.current = next;
    setDrag(next);
  }

  function cancelDrag() {
    dragRef.current = null;
    setDrag(null);
  }

  function endDrag(origin: TimelineRow) {
    const cur = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!cur) return;
    if (cur.span.startMs !== origin.startMs || cur.span.endMs !== origin.endMs) props.onReschedule?.(origin.id, cur.span);
  }

  if (rows.length === 0) {
    return <EmptyState art={props.emptyArt} title="No epics yet">{props.emptyText}</EmptyState>;
  }

  return (
    <div ref={rootRef} data-timeline data-compact={compact ? "1" : "0"} className="flex w-full min-w-0 text-sm">
      <div className="shrink-0" style={{ width: labelPx }}>
        <div style={{ height: headerH }} className="flex items-end pb-1.5 text-xs font-medium text-muted-foreground" />
        {milestones.length > 0 && (
          <div style={{ height: MILESTONE_LANE_H }} className="flex items-center text-xs font-medium text-muted-foreground">
            {compact ? "" : "Milestones"}
          </div>
        )}
        {visible.map((row) => (
          <LabelCell
            key={row.id}
            row={row}
            nested={row.kind === "story"}
            open={expanded.has(row.id)}
            compact={compact}
            selected={selected?.type === row.kind && selected.id === row.id}
            canEdit={editable && audience === "team"}
            onToggle={() => toggle(row.id)}
            onOpen={() => props.onOpen?.(row.kind, row.id)}
            onAddStory={props.onAddStory}
          />
        ))}
      </div>

      <div
        ref={scrollerRef}
        data-timeline-scroll={scrolls ? "1" : undefined}
        className={cn("min-w-0 flex-1", scrolls && "overflow-x-auto overflow-y-hidden", scrolls && !compact && "snap-x snap-mandatory")}
      >
        <div ref={gridRef} data-timeline-grid className="relative isolate" style={scrolls ? { minWidth: minGridPx } : undefined}>
          <div style={{ height: headerH }} className="flex">
            {columns.map((c) => {
              const cell = (
                <button
                  type="button"
                  key={c.key}
                  disabled={!props.onColumnClick}
                  onClick={() => props.onColumnClick?.(c)}
                  data-column={c.key}
                  data-current={c.current ? "1" : undefined}
                  style={{ flexGrow: c.weight, flexBasis: 0 }}
                  className={cn(
                    "min-w-0 snap-start border-l border-border px-1 pb-1.5 pt-1 text-center text-xs",
                    c.current ? "bg-os-accent/15 font-semibold text-foreground" : "text-muted-foreground",
                    c.muted && "opacity-60",
                    props.onColumnClick && "cursor-pointer hover:bg-muted/40",
                  )}
                >
                  <span className="block truncate">{compact ? c.compactLabel : c.label}</span>
                  {showCaptions && c.caption && <span className="block truncate text-[10px] font-normal">{c.caption}</span>}
                </button>
              );
              return (
                <HoverCard key={c.key} model={props.columnHover(c)}>
                  {cell}
                </HoverCard>
              );
            })}
          </div>

          {milestones.length > 0 && (
            <div style={{ height: MILESTONE_LANE_H }} className="relative">
              {milestones.map((m) => {
                const idx = columns.findIndex((c) => c.key === m.columnKey);
                const left = (starts[idx]! / total) * 100;
                const width = (columns[idx]!.weight / total) * 100;
                return (
                  <MilestoneChip
                    key={m.id}
                    milestone={m}
                    compact={compact}
                    style={{ left: `calc(${left}% + 4px)`, width: `calc(${width}% - 8px)` }}
                    onToggleCheck={props.onToggleCheck}
                  />
                );
              })}
            </div>
          )}

          {visible.map((row) => {
            const live = drag?.id === row.id ? drag.span : null;
            const startMs = live?.startMs ?? row.startMs;
            const endMs = live?.endMs ?? row.endMs;
            const placement = startMs !== null && endMs !== null ? placeBar(columns, startMs, endMs) : null;
            const isSelected = selected?.type === row.kind && selected.id === row.id;
            const nested = row.kind === "story";
            const h = nested ? STORY_ROW_H : ROW_H;
            const draggable = editable && audience === "team" && row.kind === "epic" && !!props.onReschedule;
            const carry = allTerms && startMs !== null && endMs !== null ? carryLabel(columns, startMs, endMs) : null;
            const barPx = placement ? placement.width * gridPx : 0;
            const unscheduled = !placement;
            const dashed = row.tone === "backlog" || unscheduled;
            const share = row.total > 0 ? Math.round((row.done / row.total) * 100) : 0;
            const text = [carry ?? row.statusLabel, row.total > 0 ? `${row.done}/${row.total}` : null]
              .filter(Boolean)
              .join("  ");
            return (
              <div key={row.id} data-row={row.id} style={{ height: h }} className="relative border-t border-border/60">
                {placement && (
                  <HoverCard model={row.hover}>
                    <div
                      data-bar={row.id}
                      style={{ left: `${placement.left * 100}%`, width: `${placement.width * 100}%`, height: nested ? 18 : 24 }}
                      className={cn(
                        "group/bar absolute top-1/2 z-[1] -translate-y-1/2 overflow-hidden rounded-md border text-xs",
                        TONE_EDGE[row.tone],
                        dashed ? "border-dashed bg-transparent" : row.tone === "done" ? TONE_FILL.done : "bg-muted/40",
                        row.muted && "opacity-50",
                        isSelected && "ring-2 ring-ring",
                      )}
                    >
                      {!dashed && row.tone !== "done" && share > 0 && (
                        <span
                          aria-hidden
                          className={cn("absolute inset-y-0 left-0", TONE_FILL[row.tone])}
                          style={{ width: `${share}%` }}
                        />
                      )}
                      <button
                        type="button"
                        aria-label={row.title}
                        onClick={() => props.onOpen?.(row.kind, row.id)}
                        className={cn(
                          "relative flex h-full w-full items-center gap-1 px-2 text-left font-medium",
                          row.tone === "done" ? TONE_INK.done : "text-foreground",
                        )}
                      >
                        {placement.clippedStart && <ChevronLeft aria-hidden className="h-3 w-3 shrink-0" />}
                        {!compact && barPx >= MIN_BAR_LABEL_PX && <span className="truncate">{text}</span>}
                        {(placement.clippedEnd || carry) && <ChevronRight aria-hidden className="ml-auto h-3 w-3 shrink-0" />}
                      </button>
                      {draggable && (
                        <>
                          <span
                            data-handle="start"
                            onPointerDown={(e) => startDrag(e, row, "start")}
                            onPointerMove={moveDrag}
                            onPointerUp={() => endDrag(row)}
                            onPointerCancel={cancelDrag}
                            className="absolute inset-y-0 left-0 z-[1] w-1.5 cursor-ew-resize touch-none hover:bg-foreground/20 touch:w-4"
                          />
                          <span
                            data-handle="end"
                            onPointerDown={(e) => startDrag(e, row, "end")}
                            onPointerMove={moveDrag}
                            onPointerUp={() => endDrag(row)}
                            onPointerCancel={cancelDrag}
                            className="absolute inset-y-0 right-0 z-[1] w-1.5 cursor-ew-resize touch-none hover:bg-foreground/20 touch:w-4"
                          />
                        </>
                      )}
                    </div>
                  </HoverCard>
                )}
                {unscheduled && (
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                    {row.startMs === null ? "Not scheduled" : "Not in this term"}
                  </span>
                )}
              </div>
            );
          })}

          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-0" style={{ top: headerH }}>
            {columns.map((c, i) => (
              <span
                key={c.key}
                className="absolute inset-y-0 border-l border-border/50"
                style={{ left: `${(starts[i]! / total) * 100}%`, width: `${(c.weight / total) * 100}%` }}
              />
            ))}
            {todayFrac !== null && (
              <span
                data-today
                className="pointer-events-none absolute bottom-0 z-[1] w-[2px] -translate-x-1/2 bg-[var(--area,var(--color-os-accent))]"
                style={{ left: `${todayFrac * 100}%`, top: laneH }}
              >
                <span className="absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 rounded-full bg-[var(--area,var(--color-os-accent))]" />
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function LabelCell({
  row,
  nested,
  open,
  compact,
  selected,
  canEdit,
  onToggle,
  onOpen,
  onAddStory,
}: {
  row: TimelineRow;
  nested: boolean;
  open: boolean;
  compact: boolean;
  selected: boolean;
  canEdit: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onAddStory?: (epicId: string) => void;
}) {
  const hasChildren = row.children.length > 0;
  return (
    <div
      data-label={row.id}
      style={{ height: nested ? STORY_ROW_H : ROW_H }}
      className={cn(
        "group/label flex items-center gap-1 border-t border-border/60 pr-1",
        nested && "pl-5",
        selected && "bg-muted/40",
      )}
    >
      {hasChildren ? (
        <button
          type="button"
          aria-label={open ? `Collapse ${row.title}` : `Expand ${row.title}`}
          aria-expanded={open}
          onClick={onToggle}
          className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
        >
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
      ) : (
        <span className="w-[22px] shrink-0" />
      )}
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "min-w-0 flex-1 truncate text-left text-foreground hover:underline",
          nested ? "text-xs" : "font-medium",
          row.muted && "opacity-60",
        )}
      >
        {row.title}
      </button>
      {canEdit && row.kind === "epic" && !compact && (
        <span className="flex shrink-0 items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover/label:opacity-100">
          <IconButton label="Add story" icon={Plus} onClick={() => onAddStory?.(row.id)} />
          <Menu
            ariaLabel={`${row.title} actions`}
            trigger={<IconButton label="More" icon={MoreHorizontal} />}
          >
            <MenuItem onSelect={onOpen}>Open epic</MenuItem>
            <MenuItem onSelect={() => onAddStory?.(row.id)}>Add story</MenuItem>
          </Menu>
        </span>
      )}
    </div>
  );
}
