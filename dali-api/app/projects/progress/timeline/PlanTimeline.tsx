import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Clock, MoreHorizontal, Plus, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { InlineEdit } from "~/components/ui/InlineEdit";
import { ContextMenu, Menu, MenuItem, Tooltip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { HoverCard } from "./HoverCard";
import { BlockedMark } from "../BlockedMark";
import { blockersOf, type DependencyIndex, type DependencyNode } from "~/projects/lib/blocked";
import { conflictCopy, dependencyArrows, type ArrowLine } from "./arrows";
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
  isWeekGrid,
  placeBar,
  placeDay,
  stepWeekZoom,
  totalWeight,
  type Span,
  type TimelineColumn,
} from "./layout";
import { MilestoneChip } from "./MilestoneChip";
import { carryLabel, isUnscheduled, type TimelineMilestone, type TimelineRow } from "./sources";
import { TONE_EDGE, TONE_FILL, TONE_INK } from "./tones";
import { EmptyState, type EmptyStateArt } from "~/components/ui/empty-state/EmptyState";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { movedOrder, type PlanKind } from "./actions";
import { NameField } from "./NameField";
import { NewStoryRow } from "./NewStoryRow";
import { storyTargetEpic } from "./planning";
import {
  PlanRowMenuItems,
  deleteCounts,
  deleteNote,
  type PlanEpicChoice,
  type PlanStoryRef,
  type PlanTaskRef,
} from "./PlanRowMenu";

export type TimelinePlanning = {
  epics: PlanEpicChoice[];
  stories: PlanStoryRef[];
  tasks: PlanTaskRef[];
  emptyTitle: string;
  emptyBody: string;
  request: { kind: "epic" | "story"; nonce: number } | null;
  onRequestHandled: () => void;
  onCreateEpic: (title: string) => Promise<boolean>;
  onCreateStory: (epicId: string, title: string) => Promise<boolean>;
  onRename: (kind: PlanKind, id: string, title: string) => void;
  onReorderEpics: (ids: string[]) => void;
  onReorderStories: (epicId: string, ids: string[]) => void;
  onMoveToEpic: (storyId: string, epicId: string) => void;
  onArchive: (row: TimelineRow) => void;
  onDelete: (row: TimelineRow, note: string) => void;
  onAddTask: (storyId: string, epicId: string) => void;
  onBringOver?: () => void;
};

export const NEW_EPIC_HINT = "Press Enter to add it. It starts this sprint and runs for two sprints.";

type Line = { type: "row"; row: TimelineRow; epic: TimelineRow | null } | { type: "add-story"; epicId: string } | { type: "pick-story" } | { type: "group"; label: string };

export type TimelineOverrun = {
  weeksOver: number;
  hover: HoverModel;
  onExtend?: () => void;
  extendLabel?: string;
  onMarkDone?: () => void;
};

export function weeksOverLabel(weeks: number): string {
  return `${weeks} ${weeks === 1 ? "week" : "weeks"} over`;
}

export type PlanTimelineProps = {
  overruns?: ReadonlyMap<string, TimelineOverrun>;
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
  /** Set when there are epics and filters could be hiding them. */
  onClearFilters?: () => void;
  measuredWidth?: number;
  planning?: TimelinePlanning;
  groupUnscheduled?: boolean;
  expandAll?: boolean;
  dependencies?: DependencyIndex;
  weekPx?: number | null;
  onWeekPxChange?: (px: number) => void;
  /** Runs the grid down to the bottom of the window when the rows are shorter. */
  fill?: boolean;
};

const ROW_H = 60;
const STORY_ROW_H = 44;
const BAR_H = 36;
const STORY_BAR_H = 28;
const MILESTONE_LANE_H = 68;
const GROUP_H = 28;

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
  const minGridPx = gridMinWidth(columns, compact, props.weekPx ?? null);
  const scrolls = width > 0 && width - labelPx < minGridPx;
  const gridPx = Math.max(scrolls ? minGridPx : 0, width - labelPx);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const expandAll = props.expandAll ?? false;
  const [flipped, setFlipped] = useState<Set<string>>(() => new Set());
  const isOpen = (id: string) => expandAll !== flipped.has(id);
  useEffect(() => {
    setFlipped(new Set());
  }, [expandAll]);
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
  const plan = props.planning;
  const planEdit = !!plan && editable && audience === "team";
  const [addingEpic, setAddingEpic] = useState(false);
  const [addingStory, setAddingStory] = useState<string | null>(null);
  const [pickingStory, setPickingStory] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);

  const zoomCenter = useRef<number | null>(null);
  const shownWeekPx = columns.length > 0 ? gridPx / columns.length : 0;
  const zoomable = !!props.onWeekPxChange && isWeekGrid(columns);
  const zoomInPx = stepWeekZoom(shownWeekPx, 1, !scrolls);
  const zoomOutPx = stepWeekZoom(shownWeekPx, -1, !scrolls);

  function zoomTo(px: number | null) {
    if (px === null) return;
    const el = scrollerRef.current;
    zoomCenter.current = el && scrolls && gridPx > 0 ? (el.scrollLeft + el.clientWidth / 2) / gridPx : null;
    props.onWeekPxChange?.(px);
  }

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const keep = zoomCenter.current;
    zoomCenter.current = null;
    if (!el) return;
    if (!scrolls) {
      centeredFor.current = null;
      return;
    }
    if (keep !== null) {
      el.scrollLeft = keep * gridPx - el.clientWidth / 2;
      return;
    }
    if (centeredFor.current === columnsKey) return;
    const left = centerScrollLeft(columns, gridPx, el.clientWidth, todayFrac);
    if (left === null) return;
    el.scrollLeft = left;
    centeredFor.current = columnsKey;
  }, [columnsKey, scrolls, gridPx, columns, todayFrac]);

  const firstUnscheduled = props.groupUnscheduled ? rows.findIndex(isUnscheduled) : -1;
  const rowLines: Line[] = rows.flatMap((r, i): Line[] => [
    ...(i === firstUnscheduled ? [{ type: "group" as const, label: "Not scheduled" }] : []),
    { type: "row", row: r, epic: null },
    ...(isOpen(r.id) ? r.children.map((c): Line => ({ type: "row", row: c, epic: r })) : []),
    ...(planEdit && addingStory === r.id ? [{ type: "add-story" as const, epicId: r.id }] : []),
  ]);

  const lines: Line[] = planEdit && pickingStory ? [{ type: "pick-story" }, ...rowLines] : rowLines;

  const blockersFor = (id: string): DependencyNode[] => {
    const node = props.dependencies?.get(id);
    return node && props.dependencies ? blockersOf(node, props.dependencies) : [];
  };

  const arrowLines: ArrowLine[] = lines.map((line) => {
    if (line.type === "group") return { h: GROUP_H, row: null };
    if (line.type !== "row") return { h: STORY_ROW_H, row: null };
    const row = line.row;
    const live = drag?.id === row.id ? drag.span : null;
    return {
      h: row.kind === "story" ? STORY_ROW_H : ROW_H,
      row: { ...row, startMs: live?.startMs ?? row.startMs, endMs: live?.endMs ?? row.endMs },
    };
  });
  const arrows = props.dependencies ? dependencyArrows(arrowLines, columns, gridPx) : [];
  const arrowRows = new Map(arrowLines.flatMap((l) => (l.row ? [[l.row.id, l.row] as const] : [])));

  function toggle(id: string) {
    setFlipped((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openEpic(id: string) {
    setFlipped((prev) => {
      return expandAll !== prev.has(id) ? prev : new Set(prev).add(id);
    });
  }

  function startStory(epicId: string) {
    setPickingStory(false);
    openEpic(epicId);
    setAddingStory(epicId);
    setFocusNonce((n) => n + 1);
  }

  function startStoryPicker() {
    setAddingStory(null);
    setPickingStory(true);
    setFocusNonce((n) => n + 1);
  }

  function startEpic() {
    setAddingEpic(true);
    setFocusNonce((n) => n + 1);
  }

  const answerRequest = useRef<(kind: "epic" | "story") => void>(() => {});
  answerRequest.current = (kind) => {
    plan?.onRequestHandled();
    if (!planEdit) return;
    if (kind === "story" && rows.length > 0) {
      const target = storyTargetEpic(selected, rows, plan?.tasks ?? []);
      if (target) startStory(target);
      else startStoryPicker();
    } else startEpic();
  };
  const requestNonce = plan?.request?.nonce;
  const requestKind = plan?.request?.kind;
  useEffect(() => {
    if (requestNonce === undefined || !requestKind) return;
    answerRequest.current(requestKind);
  }, [requestNonce, requestKind]);

  function menuFor(row: TimelineRow, epic: TimelineRow | null): ReactNode {
    if (!plan) return null;
    const isEpic = row.kind === "epic";
    const siblings = isEpic ? rows.map((r) => r.id) : (epic?.children.map((c) => c.id) ?? []);
    const order = isEpic
      ? plan.epics.map((e) => e.id)
      : plan.stories.filter((s) => s.epicId === epic?.id && !s.archived).map((s) => s.id);
    const up = movedOrder(order, siblings, row.id, -1);
    const down = movedOrder(order, siblings, row.id, 1);
    const reorder = (next: string[] | null) => {
      if (!next) return;
      if (isEpic) plan.onReorderEpics(next);
      else if (epic) plan.onReorderStories(epic.id, next);
    };
    const kind: PlanKind = isEpic ? "epic" : "story";
    const note = deleteNote(kind, deleteCounts(kind, row.id, plan.stories, plan.tasks), epic?.title);
    return (
      <PlanRowMenuItems
        row={row}
        canMoveUp={!!up}
        canMoveDown={!!down}
        moveTargets={plan.epics.filter((e) => e.id !== epic?.id)}
        deleteNote={note}
        onOpen={() => props.onOpen?.(row.kind, row.id)}
        onRename={() => setRenaming(row.id)}
        onAdd={() => (isEpic ? setTimeout(() => startStory(row.id)) : epic && plan.onAddTask(row.id, epic.id))}
        onMoveUp={() => reorder(up)}
        onMoveDown={() => reorder(down)}
        onMoveTo={(epicId) => plan.onMoveToEpic(row.id, epicId)}
        onArchive={() => plan.onArchive(row)}
        onDelete={() => plan.onDelete(row, note)}
      />
    );
  }

  const newEpicField = planEdit && addingEpic && (
    <NameField
      key={`epic-${focusNonce}`}
      label="New epic"
      placeholder="Epic name"
      onSubmit={(title) => plan.onCreateEpic(title)}
      onClose={() => setAddingEpic(false)}
    />
  );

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

  if (rows.length === 0 && props.onClearFilters && !newEpicField) {
    return (
      <NoResults title="No epics match" onClear={props.onClearFilters}>
        Epics show up here when their stories or tasks match the filters.
      </NoResults>
    );
  }

  if (rows.length === 0 && plan) {
    return (
      <div data-timeline-empty className="flex flex-col items-center">
        <EmptyState
          art="timeline-bars"
          title={plan.emptyTitle}
          actions={
            planEdit ? (
              <>
                <Button onClick={startEpic}>
                  New epic
                </Button>
                {plan.onBringOver && (
                  <Button variant="secondary" onClick={plan.onBringOver}>
                    Bring over unfinished epics
                  </Button>
                )}
              </>
            ) : undefined
          }
        >
          {planEdit ? plan.emptyBody : props.emptyText}
        </EmptyState>
        {newEpicField && (
          <div data-new-epic className="flex w-full max-w-md flex-col gap-1">
            {newEpicField}
            <p className="text-xs text-muted-foreground">{NEW_EPIC_HINT}</p>
          </div>
        )}
      </div>
    );
  }

  if (rows.length === 0) {
    return <EmptyState art={props.emptyArt} title="No epics yet">{props.emptyText}</EmptyState>;
  }

  return (
    <div ref={rootRef} data-timeline data-compact={compact ? "1" : "0"} className={cn("flex w-full min-w-0 text-sm", props.fill && "md:min-h-[calc(100vh-18rem)]")}>
      <div className="shrink-0" style={{ width: labelPx }}>
        <div style={{ height: headerH }} className="flex items-center justify-end pr-1">
          {zoomable && (
            <div role="group" aria-label="Week width" className="flex items-center">
              <IconButton label="Zoom out" icon={ZoomOut} disabled={zoomOutPx === null} onClick={() => zoomTo(zoomOutPx)} />
              <IconButton label="Zoom in" icon={ZoomIn} disabled={zoomInPx === null} onClick={() => zoomTo(zoomInPx)} />
            </div>
          )}
        </div>
        {milestones.length > 0 && (
          <div style={{ height: MILESTONE_LANE_H }} className="flex items-center text-xs font-medium text-muted-foreground">
            {compact ? "" : "Milestones"}
          </div>
        )}
        {lines.map((line) =>
          line.type === "group" ? (
            <div key="group-unscheduled" data-group="unscheduled" style={{ height: GROUP_H }} className="flex items-end border-t border-border pb-1 text-xs font-medium text-muted-foreground">
              {line.label}
            </div>
          ) : line.type === "pick-story" ? (
            <div key="pick-story" data-pick-story style={{ height: STORY_ROW_H }} className="flex items-center gap-1 pl-5 pr-1">
              <NewStoryRow
                key={`pick-${focusNonce}`}
                epics={rows.map((r) => ({ id: r.id, title: r.title }))}
                onCreate={async (epicId, title) => {
                  const ok = await plan!.onCreateStory(epicId, title);
                  if (ok) {
                    openEpic(epicId);
                    setPickingStory(false);
                  }
                  return ok;
                }}
                onClose={() => setPickingStory(false)}
              />
            </div>
          ) : line.type === "add-story" ? (
            <div key={`add-${line.epicId}`} data-add-story={line.epicId} style={{ height: STORY_ROW_H }} className="flex items-center border-t border-border pl-5 pr-1">
              <NameField
                key={`story-${focusNonce}`}
                label="New story"
                placeholder="Story name"
                onSubmit={(title) => plan!.onCreateStory(line.epicId, title)}
                onClose={() => setAddingStory(null)}
              />
            </div>
          ) : (
            <LabelCell
              key={line.row.id}
              row={line.row}
              nested={line.row.kind === "story"}
              open={isOpen(line.row.id)}
              compact={compact}
              selected={selected?.type === line.row.kind && selected.id === line.row.id}
              canEdit={editable && audience === "team"}
              blockers={blockersFor(line.row.id)}
              onToggle={() => toggle(line.row.id)}
              onOpen={() => props.onOpen?.(line.row.kind, line.row.id)}
              onAddStory={props.onAddStory}
              plan={
                planEdit
                  ? {
                      items: menuFor(line.row, line.epic),
                      renaming: renaming === line.row.id,
                      onAddStory: () => startStory(line.row.id),
                      onRename: (title) => plan!.onRename(line.row.kind as PlanKind, line.row.id, title),
                      onRenameDone: () => setRenaming(null),
                    }
                  : undefined
              }
            />
          ),
        )}
        {planEdit && (
          <div data-new-epic style={{ height: ROW_H }} className="flex items-center gap-1 border-t border-border pr-1">
            {newEpicField || (
              <button
                type="button"
                onClick={startEpic}
                className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-xs text-muted-foreground hover:text-foreground touch:min-h-[40px]"
              >
                <Plus className="size-icon-sm" aria-hidden />
                New epic
              </button>
            )}
          </div>
        )}
      </div>

      <div
        ref={scrollerRef}
        data-timeline-scroll={scrolls ? "1" : undefined}
        className={cn("flex min-w-0 flex-1", scrolls && "overflow-x-auto overflow-y-hidden", scrolls && !compact && "snap-x snap-mandatory")}
      >
        <div ref={gridRef} data-timeline-grid className="relative isolate min-w-0 flex-1" style={scrolls ? { minWidth: minGridPx } : undefined}>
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
                    c.current ? "bg-os-accent-ink/15 font-semibold text-foreground" : "text-muted-foreground",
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

          {lines.map((line) => {
            if (line.type === "group") {
              return <div key="group-unscheduled" style={{ height: GROUP_H }} className="relative border-t border-border" />;
            }
            if (line.type === "pick-story") {
              return <div key="pick-story" style={{ height: STORY_ROW_H }} className="relative" />;
            }
            if (line.type === "add-story") {
              return <div key={`add-${line.epicId}`} style={{ height: STORY_ROW_H }} className="relative border-t border-border" />;
            }
            const row = line.row;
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
            const overrun = row.kind === "epic" ? props.overruns?.get(row.id) : undefined;
            const text = [carry ?? row.statusLabel, row.total > 0 ? `${row.done}/${row.total}` : null]
              .filter(Boolean)
              .join("  ");
            return (
              <div key={row.id} data-row={row.id} style={{ height: h }} className="relative border-t border-border">
                {placement && (
                  <HoverCard model={row.hover}>
                    <div
                      data-bar={row.id}
                      style={{ left: `${placement.left * 100}%`, width: `${placement.width * 100}%`, height: nested ? STORY_BAR_H : BAR_H }}
                      className={cn(
                        "group/bar absolute top-1/2 z-[1] -translate-y-1/2 overflow-hidden rounded-md border text-xs",
                        TONE_EDGE[row.tone],
                        dashed ? "border-dashed bg-transparent" : row.tone === "done" ? TONE_FILL.done : "bg-muted/40",
                        row.muted && "opacity-50",
                        isSelected && "ring-2 ring-ring",
                        overrun && "outline outline-[1.5px] -outline-offset-1 outline-os-amber",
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
                        {placement.clippedStart && <ChevronLeft aria-hidden className="size-icon-sm shrink-0" />}
                        {!compact && barPx >= MIN_BAR_LABEL_PX && <span className="truncate">{text}</span>}
                        {(placement.clippedEnd || carry) && <ChevronRight aria-hidden className="ml-auto size-icon-sm shrink-0" />}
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
                {overrun && placement && todayFrac !== null && todayFrac > placement.left + placement.width && (
                  <HoverCard
                    model={overrun.hover}
                    actions={
                      <>
                        {overrun.onExtend && (
                          <Button variant="secondary" size="sm" onClick={overrun.onExtend}>
                            {overrun.extendLabel ?? "Extend"}
                          </Button>
                        )}
                        {overrun.onMarkDone && (
                          <Button variant="secondary" size="sm" onClick={overrun.onMarkDone}>
                            Mark done
                          </Button>
                        )}
                      </>
                    }
                  >
                    <div
                      data-overrun={row.id}
                      style={{
                        left: `${(placement.left + placement.width) * 100}%`,
                        width: `${(todayFrac - placement.left - placement.width) * 100}%`,
                        height: nested ? STORY_BAR_H : BAR_H,
                      }}
                      className="absolute top-1/2 z-[1] flex -translate-y-1/2 items-center gap-1 overflow-hidden rounded-md border border-dashed border-os-amber bg-os-amber/[0.08] px-1.5 text-xs text-os-amber"
                    >
                      <Clock aria-hidden className="size-icon-sm shrink-0" />
                      <span className="truncate">{weeksOverLabel(overrun.weeksOver)}</span>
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

          {arrows.length > 0 && (
            <svg
              data-dependency-arrows
              aria-hidden
              width={gridPx}
              height={arrowLines.reduce((sum, l) => sum + l.h, 0)}
              className="pointer-events-none absolute left-0 z-[2] overflow-visible"
              style={{ top: headerH + laneH }}
            >
              <defs>
                <marker id="dep-arrow-ok" viewBox="0 0 9 9" refX="8" refY="4.5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
                  <path d="M0 0 L9 4.5 L0 9 Z" className="fill-muted-foreground" />
                </marker>
                <marker id="dep-arrow-conflict" viewBox="0 0 9 9" refX="8" refY="4.5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
                  <path d="M0 0 L9 4.5 L0 9 Z" className="fill-os-amber" />
                </marker>
              </defs>
              {arrows.map((a) => {
                const conflict = a.state === "conflict";
                const dependent = arrowRows.get(a.dependentId)!;
                const blocker = arrowRows.get(a.blockerId)!;
                const copy = conflict ? conflictCopy(dependent, blocker, columns) : null;
                return (
                  <g key={a.key} data-arrow={a.state} data-blocker={a.blockerId} data-dependent={a.dependentId}>
                    <path d={a.d} fill="none" strokeWidth={5} strokeLinejoin="round" className="stroke-background" data-arrow-halo />
                    <path
                      d={a.d}
                      fill="none"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeDasharray={conflict ? "6 4" : undefined}
                      markerEnd={`url(#dep-arrow-${a.state})`}
                      className={conflict ? "stroke-os-amber" : "stroke-muted-foreground"}
                      data-arrow-line
                    />
                    <circle
                      cx={a.start.x}
                      cy={a.start.y}
                      r={3}
                      strokeWidth={1.5}
                      className={cn("stroke-background", conflict ? "fill-os-amber" : "fill-muted-foreground")}
                      data-arrow-start
                    />
                    {copy && (
                      <Tooltip
                        variant="rich"
                        content={
                          <span data-arrow-hover className="flex flex-col gap-1">
                            <span className="font-semibold">{copy.title}</span>
                            <span className="text-muted-foreground">{copy.body}</span>
                          </span>
                        }
                      >
                        <path d={a.d} fill="none" stroke="transparent" strokeWidth={12} style={{ pointerEvents: "stroke" }} data-arrow-hit />
                      </Tooltip>
                    )}
                  </g>
                );
              })}
            </svg>
          )}

          {planEdit && (
            <div style={{ height: ROW_H }} className="relative z-[1] flex items-center border-t border-border px-2 text-xs text-muted-foreground">
              {addingEpic && (
                <span className="sticky left-2" style={width > 0 ? { maxWidth: width - labelPx - 16 } : undefined}>
                  {NEW_EPIC_HINT}
                </span>
              )}
            </div>
          )}

          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-0" style={{ top: headerH }}>
            {columns.map((c, i) => (
              <span
                key={c.key}
                className="absolute inset-y-0 border-l border-border"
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

type LabelPlan = {
  items: ReactNode;
  renaming: boolean;
  onAddStory: () => void;
  onRename: (title: string) => void;
  onRenameDone: () => void;
};

function openContextMenuFromKeyboard(e: ReactKeyboardEvent<HTMLDivElement>) {
  if (!((e.shiftKey && e.key === "F10") || e.key === "ContextMenu")) return;
  e.preventDefault();
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: rect.left + 24, clientY: rect.bottom }));
}

function LabelCell({
  row,
  nested,
  open,
  compact,
  selected,
  canEdit,
  blockers,
  onToggle,
  onOpen,
  onAddStory,
  plan,
}: {
  row: TimelineRow;
  nested: boolean;
  open: boolean;
  compact: boolean;
  selected: boolean;
  canEdit: boolean;
  blockers: DependencyNode[];
  onToggle: () => void;
  onOpen: () => void;
  onAddStory?: (epicId: string) => void;
  plan?: LabelPlan;
}) {
  const hasChildren = row.children.length > 0;
  const cell = (
    <div
      data-label={row.id}
      style={{ height: nested ? STORY_ROW_H : ROW_H }}
      onKeyDown={plan ? openContextMenuFromKeyboard : undefined}
      className={cn(
        "group/label flex items-center gap-1 border-t border-border pr-1",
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
          className="shrink-0 rounded-md p-0.5 text-muted-foreground hover:text-foreground"
        >
          {open ? <ChevronDown className="size-icon-sm" /> : <ChevronRight className="size-icon-sm" />}
        </button>
      ) : (
        <span className="w-[22px] shrink-0" />
      )}
      {plan?.renaming ? (
        <InlineEdit
          variant="quiet"
          value={row.title}
          ariaLabel={`Rename ${row.title}`}
          autoFocus
          selectOnFocus
          className="min-w-0 flex-1"
          onSave={plan.onRename}
          onSettled={plan.onRenameDone}
        />
      ) : (
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            "min-w-0 flex-1 truncate text-left text-foreground hover:underline",
            !nested && "font-medium",
            row.muted && "opacity-60",
          )}
        >
          {row.title}
        </button>
      )}
      {blockers.length > 0 && !plan?.renaming && <BlockedMark blockers={blockers} iconOnly />}
      {plan && !compact && !plan.renaming && (
        <span className="flex shrink-0 items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover/label:opacity-100 touch:opacity-100">
          {row.kind === "epic" && <IconButton label="Add story" icon={Plus} onClick={plan.onAddStory} />}
          <Menu ariaLabel={`Actions for ${row.title}`} trigger={<IconButton label={`Actions for ${row.title}`} icon={MoreHorizontal} />}>
            {plan.items}
          </Menu>
        </span>
      )}
      {!plan && canEdit && row.kind === "epic" && !compact && (
        <span className="flex shrink-0 items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover/label:opacity-100 touch:opacity-100">
          <IconButton label="Add story" icon={Plus} onClick={() => onAddStory?.(row.id)} />
          <Menu
            ariaLabel={`Actions for ${row.title}`}
            trigger={<IconButton label={`Actions for ${row.title}`} icon={MoreHorizontal} />}
          >
            <MenuItem onSelect={onOpen}>Open epic</MenuItem>
            <MenuItem onSelect={() => onAddStory?.(row.id)}>Add story</MenuItem>
          </Menu>
        </span>
      )}
    </div>
  );
  if (!plan) return cell;
  return (
    <ContextMenu ariaLabel={`Actions for ${row.title}`} items={plan.items}>
      {cell}
    </ContextMenu>
  );
}
