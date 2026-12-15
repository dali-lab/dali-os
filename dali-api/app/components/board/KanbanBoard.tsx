import { Fragment, useState, type CSSProperties, type ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  closestCorners,
  pointerWithin,
  useDndContext,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown } from "lucide-react";
import { cn } from "~/lib/cn";

export type KanbanColumn<TCard> = {
  /** Droppable id (status, projectId, UNASSIGNED, delib column). */
  id: string;
  title: ReactNode;
  /** e.g. "3 assigned", a count, a StatusPill. */
  subtitle?: ReactNode;
  cards: TCard[];
  /** Override shell classes per column (delibs color theming, staffing tone). */
  className?: string;
  /** Override the header container classes (delibs header theming). */
  headerClassName?: string;
  /** Inline header styles, for theming that comes from CSS variables rather
   *  than utility classes (the task board's per-status bands). */
  headerStyle?: CSSProperties;
  /** Override the card-list container classes (staffing scroll, delibs spacing). */
  listClassName?: string;
  /** Finalize button, count badge — rendered on the right of the header. */
  headerExtra?: ReactNode;
  /** Rendered inside the card list, above the cards (TaskBoard's per-column Add task). */
  listHeader?: ReactNode;
  /** Rendered inside the card list, below the cards (an inline add row). */
  listFooter?: ReactNode;
  /** Per-column count badge content. Defaults to the card count. */
  count?: ReactNode;
  /** Custom empty-state markup (delibs dashed box, staffing tall drop target). */
  renderEmpty?: () => ReactNode;
};

/** Props passed to `renderCard` so the card body wires drag + dragging state. */
export type KanbanCardRenderOpts = {
  isDragging: boolean;
  /**
   * Spread onto the element that should initiate a drag — a GripVertical handle
   * (TaskBoard) or the whole card body (Applications / Staffing). Empty when the
   * board is read-only.
   */
  dragHandleProps: Record<string, unknown>;
};

export type KanbanBoardProps<TCard> = {
  /** Fixed, unique per mounted board — keeps SSR/client dnd-kit ids deterministic. */
  id: string;
  columns: KanbanColumn<TCard>[];
  getCardId: (card: TCard) => string;
  /** Data attached to the draggable; surfaced on event.active.data.current. */
  getCardData: (card: TCard) => Record<string, unknown>;
  renderCard: (card: TCard, opts: KanbanCardRenderOpts) => ReactNode;
  /** false => read-only board (no drag listeners, no grab cursor). */
  draggable: boolean;
  onDragEnd: (event: DragEndEvent) => void;
  onDragStart?: (event: DragStartEvent) => void;
  onDragCancel?: () => void;
  /** Opt in to within-column ordering (SortableContext + vertical strategy). */
  sortable?: boolean;
  /** Custom floating copy while dragging. Defaults to the card's own renderCard. */
  renderOverlay?: (activeCardId: string | null) => ReactNode;
  /** Layout: flex row (default) or CSS grid (delibs). */
  layout?: "row" | "grid";
  /** Activation distance for the pointer sensor (disambiguates click vs drag). */
  activationDistance?: number;
  /** Collision strategy. Sortable boards default to pointerFirstCollision. */
  collisionDetection?: CollisionDetection;
  /**
   * Draw a dashed "drops here" outline at the slot the dragged card would take.
   * Opt-in: only the task board's tall columns have the room for it.
   */
  dropPlaceholder?: boolean;
  error?: string | null;
  emptyLabel?: ReactNode;
  /**
   * Stretch the board to fill its flex parent (a `fitViewport` page) so columns
   * take the remaining viewport height and scroll internally. Each column's
   * `listClassName` must then carry its own `md:min-h-0 md:flex-1 overflow-y-auto`.
   */
  fillHeight?: boolean;
};

// Default drop-target resolution for sortable multi-column boards: go by the
// POINTER, not the dragged card's corners. closestCorners averages distance over
// all four corners, which mis-ranks a column that flex-stretches to match a busy
// neighbor while staying empty — its far-away bottom corners lose every collision
// to the small, pointer-aligned cards packed in the column beside it, so a card
// dropped over the empty column silently resolves to (and saves into) the
// neighbor. That's the "task dropped on In review lands in In progress / Done and
// vanishes from In review" bug: In review sits empty between the two busiest
// columns. pointerWithin targets whatever is directly under the pointer — the
// empty column, or a card when hovering one so within-column reorder still
// resolves an index — and we fall back to closestCorners only when the pointer is
// outside every droppable (a fast drag through the inter-column gutter or off the
// board edge) so the drop still lands somewhere sensible.
export const pointerFirstCollision: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  return pointerCollisions.length > 0 ? pointerCollisions : closestCorners(args);
};

// The unified board primitive: owns the DndContext (with a fixed id so SSR and
// client agree — see the per-board comments below), the column row/shell, the
// coral `isOver` ring, the Empty placeholder, the destructive error banner, the
// draggable card wrapper, and the optional SortableContext + DragOverlay.
export function KanbanBoard<TCard>({
  id,
  columns,
  getCardId,
  getCardData,
  renderCard,
  draggable,
  onDragEnd,
  onDragStart,
  onDragCancel,
  sortable = false,
  renderOverlay,
  layout = "row",
  activationDistance = 6,
  collisionDetection,
  dropPlaceholder = false,
  error,
  emptyLabel = "No tasks in this column",
  fillHeight = false,
}: KanbanBoardProps<TCard>) {
  // A small activation distance disambiguates a click from a drag: a press that
  // moves less than the threshold fires the card's onClick; past it a drag
  // starts and the click is suppressed. This replaces the bespoke
  // `wasDragging` click-suppression DelibsKanban used with native HTML5 drag.
  const sensors = useSensors(
    // Mouse: distance-drag keeps desktop click vs drag disambiguation intact.
    useSensor(MouseSensor, { activationConstraint: { distance: activationDistance } }),
    // Touch: press-and-hold 200ms then allow 8px of tolerance so a gentle tap
    // still fires onClick while a deliberate press starts the drag.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );

  const [activeId, setActiveId] = useState<string | null>(null);

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
    onDragStart?.(event);
  }
  function handleDragEnd(event: DragEndEvent) {
    setActiveId(null);
    onDragEnd(event);
  }
  function handleDragCancel() {
    setActiveId(null);
    onDragCancel?.();
  }

  const activeCard =
    activeId === null
      ? undefined
      : columns.flatMap((c) => c.cards).find((c) => getCardId(c) === activeId);

  const containerClass =
    layout === "grid"
      ? "grid gap-4"
      : cn(
          "flex flex-col gap-3 pt-1 pb-3 px-0.5 md:flex-row md:overflow-x-auto",
          fillHeight && "md:min-h-0 md:flex-1",
        );
  const containerStyle: CSSProperties | undefined =
    layout === "grid"
      ? { gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }
      : undefined;

  return (
    <div className={cn("flex flex-col gap-3", fillHeight && "md:min-h-0 md:flex-1")}>
      {error && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-md px-3 py-2">
          {error}
        </div>
      )}

      <DndContext
        id={id}
        sensors={sensors}
        collisionDetection={
          collisionDetection ?? (sortable ? pointerFirstCollision : undefined)
        }
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <div className={containerClass} style={containerStyle}>
          {columns.map((column) => (
            <BoardColumn
              key={column.id}
              column={column}
              getCardId={getCardId}
              getCardData={getCardData}
              renderCard={renderCard}
              draggable={draggable}
              sortable={sortable}
              layout={layout}
              emptyLabel={emptyLabel}
              dropPlaceholder={dropPlaceholder}
            />
          ))}
        </div>

        {/* Scrolling column lists clip an in-flow card, so the dragged copy always floats. */}
        <DragOverlay>
          {renderOverlay
            ? renderOverlay(activeId)
            : activeCard !== undefined &&
              renderCard(activeCard, { isDragging: false, dragHandleProps: {} })}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

function BoardColumn<TCard>({
  column,
  getCardId,
  getCardData,
  renderCard,
  draggable,
  sortable,
  layout,
  emptyLabel,
  dropPlaceholder,
}: {
  column: KanbanColumn<TCard>;
  getCardId: (card: TCard) => string;
  getCardData: (card: TCard) => Record<string, unknown>;
  renderCard: (card: TCard, opts: KanbanCardRenderOpts) => ReactNode;
  draggable: boolean;
  sortable: boolean;
  layout: "row" | "grid";
  emptyLabel: ReactNode;
  dropPlaceholder: boolean;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: column.id });
  const cardIds = column.cards.map(getCardId);

  // Where the dragged card would land in THIS column, or -1 for "not here".
  // `isOver` alone isn't enough: pointerFirstCollision resolves to the card
  // under the pointer, so a column whose cards you're hovering never reports
  // itself as over. Reading the context's `over` covers both — the column
  // shell (append) and one of its cards (insert at that card's index).
  const { over, active } = useDndContext();
  const overId = over ? String(over.id) : null;
  const activeId = active ? String(active.id) : null;
  const overCardIndex = overId ? cardIds.indexOf(overId) : -1;
  const dropIndex =
    !dropPlaceholder || overId === null || overId === activeId
      ? -1
      : overId === column.id
        ? column.cards.length
        : overCardIndex;

  // The flex-row shell every dnd-kit board shared (the three near-identical
  // spellings the boards had drifted into); grid columns (delibs) bring their
  // own shape via `className`. The coral `isOver` ring is applied uniformly.
  const shellClass =
    column.className ??
    // 12px, not the 24px card corner: a column runs the height of the
    // board, and the bigger radius reads as a bubble at that size.
    // w-full md:w-64 = stack single-column on mobile, fixed width at md+.
    "flex-shrink-0 w-full md:w-64 border border-transparent rounded-os-item bg-os-card flex flex-col";

  // The dashed "it lands here" outline, spliced in at `dropIndex`. On an empty
  // column it stands in for the Empty label entirely, so a drop target that
  // looks like nothing still looks like somewhere to drop.
  const placeholder = dropIndex >= 0 && (
    <div
      key="drop-placeholder"
      aria-hidden
      className="h-16 shrink-0 border-2 border-dashed rounded-os-item border-os-accent/50 bg-os-accent/5"
    />
  );

  const list = (
    <>
      {column.cards.length === 0 ? (
        placeholder || (
          column.renderEmpty ? (
            column.renderEmpty()
          ) : (
            <div
              data-empty-column
              className="flex flex-col items-center gap-1.5 rounded-os-item border border-dashed border-os-container px-3 py-6 text-center text-sm text-muted-foreground"
            >
              {emptyLabel && <ArrowDown className="h-4 w-4" strokeWidth={1.5} aria-hidden />}
              {emptyLabel}
            </div>
          )
        )
      ) : (
        <>
          {column.cards.map((card, i) => (
            <Fragment key={getCardId(card)}>
              {i === dropIndex && placeholder}
              <CardWrapper
                card={card}
                getCardId={getCardId}
                getCardData={getCardData}
                renderCard={renderCard}
                draggable={draggable}
                sortable={sortable}
              />
            </Fragment>
          ))}
          {dropIndex >= column.cards.length && placeholder}
        </>
      )}
    </>
  );

  return (
    <div
      ref={setNodeRef}
      data-testid="board-column"
      className={cn(
        shellClass,
        (isOver || dropIndex >= 0) && "ring-2 ring-os-accent-ink/50",
      )}
    >
      <div
        style={column.headerStyle}
        className={
          column.headerClassName ??
          "px-3 py-2 border-b border-border flex items-center justify-between"
        }
      >
        {/* Only take the growing slot when there's a title/subtitle to show.
            A collapsed column has none, so an empty flex-1 spacer here would
            shove its headerExtra (the expand button) off-centre. */}
        {(column.title != null || column.subtitle != null) && (
          <div className="min-w-0 flex-1">
            {/* The os type scale starts a step up from the brand shell's: a
                column name is 16px there, its counts 12px, not 14/11. */}
            <div
              className="text-foreground truncate text-base font-medium"
              title={typeof column.title === "string" ? column.title : undefined}
            >
              {column.title}
            </div>
            {column.subtitle != null && (
              <div className="text-muted-foreground text-xs">
                {column.subtitle}
              </div>
            )}
          </div>
        )}
        {column.headerExtra ?? (
          <div
            className="text-muted-foreground flex-shrink-0 text-xs"
          >
            {column.count ?? column.cards.length}
          </div>
        )}
      </div>

      <div
        className={
          column.listClassName ??
          (layout === "grid" ? "space-y-2" : "flex flex-col gap-2 p-2 min-h-[120px]")
        }
      >
        {column.listHeader}
        {sortable ? (
          <SortableContext items={cardIds} strategy={verticalListSortingStrategy}>
            {list}
          </SortableContext>
        ) : (
          list
        )}
        {column.listFooter}
      </div>
    </div>
  );
}

function CardWrapper<TCard>({
  card,
  getCardId,
  getCardData,
  renderCard,
  draggable,
  sortable,
}: {
  card: TCard;
  getCardId: (card: TCard) => string;
  getCardData: (card: TCard) => Record<string, unknown>;
  renderCard: (card: TCard, opts: KanbanCardRenderOpts) => ReactNode;
  draggable: boolean;
  sortable: boolean;
}) {
  if (sortable) {
    return (
      <SortableCardWrapper
        card={card}
        getCardId={getCardId}
        getCardData={getCardData}
        renderCard={renderCard}
        draggable={draggable}
      />
    );
  }
  return (
    <DraggableCardWrapper
      card={card}
      getCardId={getCardId}
      getCardData={getCardData}
      renderCard={renderCard}
      draggable={draggable}
    />
  );
}

// Bare draggable wrapper (TaskBoard / Applications): no within-column reorder.
function DraggableCardWrapper<TCard>({
  card,
  getCardId,
  getCardData,
  renderCard,
  draggable,
}: {
  card: TCard;
  getCardId: (card: TCard) => string;
  getCardData: (card: TCard) => Record<string, unknown>;
  renderCard: (card: TCard, opts: KanbanCardRenderOpts) => ReactNode;
  draggable: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: getCardId(card),
    data: getCardData(card),
    disabled: !draggable,
  });

  const dragHandleProps = draggable
    ? ({ ...attributes, ...listeners } as Record<string, unknown>)
    : {};

  return (
    <div ref={setNodeRef} className="dnd-touch-handle">
      {renderCard(card, { isDragging, dragHandleProps })}
    </div>
  );
}

// Sortable wrapper (StaffingBoard): siblings animate to make room; the dragged
// card is dimmed and its floating copy is rendered by the DragOverlay.
function SortableCardWrapper<TCard>({
  card,
  getCardId,
  getCardData,
  renderCard,
  draggable,
}: {
  card: TCard;
  getCardId: (card: TCard) => string;
  getCardData: (card: TCard) => Record<string, unknown>;
  renderCard: (card: TCard, opts: KanbanCardRenderOpts) => ReactNode;
  draggable: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({
      id: getCardId(card),
      data: getCardData(card),
      disabled: !draggable,
    });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  const dragHandleProps = draggable
    ? ({ ...attributes, ...listeners } as Record<string, unknown>)
    : {};

  return (
    <div ref={setNodeRef} style={style} className="dnd-touch-handle">
      {renderCard(card, { isDragging, dragHandleProps })}
    </div>
  );
}
