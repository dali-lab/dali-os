import { useCallback, useMemo, useState } from "react";
import { useRevalidator } from "react-router";
import type { DragEndEvent } from "@dnd-kit/core";
import { ChevronsLeft, ChevronsRight, MoreHorizontal } from "lucide-react";
import { Menu, MenuItem, Tooltip } from "~/components/ui/floating";
import { Confetti } from "~/components/Confetti";
import { KanbanBoard, type KanbanColumn } from "~/components/board/KanbanBoard";
import { cn } from "~/lib/cn";
import { isList, listCodec, usePersistedState } from "~/hooks/usePersistedState";
import { useOptimisticBoardMove } from "~/components/board/useOptimisticBoardMove";
import {
  PARTNER_STAGES,
  PARTNER_STAGE_LABELS,
  type PartnerStage,
} from "../lib/partner-application";
import {
  buildPartnerBoard,
  filterPartnerCards,
  movePartnerInBoard,
  sortPartnerBoard,
  type PartnerCardModel,
  type PartnerCardSort,
  type PartnerFilters,
} from "../lib/partner-board";
import { STAGE_TONE } from "../lib/partner-home";
import { PartnerCard } from "./PartnerCard";

const META_TEXT = "text-xs";

const COLLAPSED_KEY = "partnerboard:collapsedCols";
const stageListCodec = listCodec<PartnerStage>((v): v is PartnerStage => PARTNER_STAGES.includes(v as PartnerStage));

export function PartnerBoard({
  cards: initialCards,
  canEdit,
  staleDays,
  currentTermStartIso,
  query,
  filters,
  sort,
  onOpen,
}: {
  cards: PartnerCardModel[];
  canEdit: boolean;
  staleDays: number;
  currentTermStartIso: string | null;
  query: string;
  filters: PartnerFilters;
  sort: PartnerCardSort;
  onOpen: (id: string) => void;
}) {
  const { items: cards, move, error } = useOptimisticBoardMove<PartnerCardModel>(initialCards);
  const revalidator = useRevalidator();
  const refresh = useCallback(() => {
    if (revalidator.state === "idle") void revalidator.revalidate();
  }, [revalidator]);

  const [celebrate, setCelebrate] = useState(false);

  const [collapsedCols, persistCollapsed] = usePersistedState<PartnerStage[]>(
    COLLAPSED_KEY,
    [],
    isList<PartnerStage>,
    stageListCodec,
  );
  const toggleCollapsed = useCallback(
    (stage: PartnerStage) =>
      persistCollapsed(
        collapsedCols.includes(stage)
          ? collapsedCols.filter((s) => s !== stage)
          : [...collapsedCols, stage],
      ),
    [collapsedCols, persistCollapsed],
  );

  const filteredCards = useMemo(
    () => filterPartnerCards(cards, filters, query, { staleDays, currentTermStartIso }),
    [cards, filters, query, staleDays, currentTermStartIso],
  );

  const manualSort = sort === "manual";
  const board = useMemo(
    () => sortPartnerBoard(buildPartnerBoard(filteredCards), sort),
    [filteredCards, sort],
  );

  async function persistMove(id: string, stage: PartnerStage, orderedIds: string[]): Promise<void> {
    const res = await fetch(`/api/partner-applications/${id}/move`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage, orderedIds }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? `Request failed: ${res.status}`);
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    if (!canEdit) return;
    const overId = event.over?.id;
    if (!overId || typeof overId !== "string") return;
    const data = event.active.data.current as
      | { applicationId?: string; fromStage?: PartnerStage }
      | undefined;
    const id = data?.applicationId;
    const fromStage = data?.fromStage;
    if (!id || !fromStage) return;

    let toStage: PartnerStage;
    let targetIndex: number;
    if (PARTNER_STAGES.includes(overId as PartnerStage)) {
      toStage = overId as PartnerStage;
      if (toStage === fromStage) return;
      targetIndex = -1;
    } else {
      const overCard = cards.find((c) => c.id === overId);
      if (!overCard || overCard.id === id) return;
      toStage = overCard.stage;
      if (!manualSort && toStage === fromStage) return;
      targetIndex = manualSort
        ? buildPartnerBoard(cards)[toStage].findIndex((c) => c.id === overId)
        : -1;
    }

    const orderedIds = movePartnerInBoard(cards, id, toStage, targetIndex).orderedIds;
    move(
      (cur) => movePartnerInBoard(cur, id, toStage, targetIndex).cards,
      () => persistMove(id, toStage, orderedIds).then(refresh),
    );
    if (toStage === "Accepted" && fromStage !== "Accepted") setCelebrate(true);
  }

  const columns: KanbanColumn<PartnerCardModel>[] = PARTNER_STAGES.map((stage) => {
    const label = PARTNER_STAGE_LABELS[stage];
    const stageCards = board[stage] ?? [];
    const collapsed = collapsedCols.includes(stage);

    if (collapsed) {
      return {
        id: stage,
        collapsed: true,
        className: "w-full md:w-11",
        headerExtra: (
          <Tooltip content={`Expand ${label}`}>
            <button
              type="button"
              onClick={() => toggleCollapsed(stage)}
              className="rounded-md p-0.5 text-muted-foreground hover:bg-muted"
              aria-label={`Expand ${label} column`}
            >
              <ChevronsRight className="size-icon" aria-hidden />
            </button>
          </Tooltip>
        ),
        cards: [],
        listClassName: "flex flex-1 flex-row items-center gap-2 p-2 md:flex-col md:px-0 md:py-3",
        renderEmpty: () => (
          <Tooltip content={`Expand ${label}`}>
            <button
              type="button"
              onClick={() => toggleCollapsed(stage)}
              className="flex flex-1 items-center gap-2 text-muted-foreground hover:text-foreground md:flex-col"
            >
              <span className={cn(META_TEXT, "font-medium")}>{stageCards.length}</span>
              <span
                className="whitespace-nowrap text-sm md:[writing-mode:vertical-rl]"
              >
                {label}
              </span>
            </button>
          </Tooltip>
        ),
      };
    }

    return {
      id: stage,
      title: label,
      meaning: STAGE_TONE[stage],
      className: "w-full md:flex-1 md:min-w-[15rem]",
      headerExtra: (
          <Menu
            align="right"
            ariaLabel={`${label} column actions`}
            trigger={
              <button
                type="button"
                className="rounded-md p-0.5 text-muted-foreground hover:bg-muted"
                aria-label={`${label} column actions`}
              >
                <MoreHorizontal className="size-icon" aria-hidden />
              </button>
            }
          >
            <MenuItem
              icon={<ChevronsLeft className="size-icon" aria-hidden />}
              onSelect={() => toggleCollapsed(stage)}
            >
              Collapse column
            </MenuItem>
          </Menu>
      ),
      cards: stageCards,
      // Below md the columns stack and cap themselves; from md up the
      // fitViewport page hands them the remaining height and they scroll inside.
      listClassName:
        "flex flex-col gap-2 p-2 overflow-y-auto min-h-[240px] max-h-[calc(100dvh-14rem)] md:min-h-0 md:max-h-none md:flex-1",
    };
  });

  return (
    <div className={"flex flex-col gap-4 md:min-h-0 md:flex-1"}>
      <Confetti trigger={celebrate} onFire={() => setCelebrate(false)} />

      {query.trim() && filteredCards.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No applications match &ldquo;{query.trim()}&rdquo;.
        </p>
      )}

      <KanbanBoard<PartnerCardModel>
        id="partner-board"
        fillHeight
        columns={columns}
        getCardId={(c) => c.id}
        getCardData={(c) => ({ applicationId: c.id, fromStage: c.stage })}
        draggable={canEdit}
        sortable={manualSort}
        dropPlaceholder={manualSort}
        onDragEnd={handleDragEnd}
        error={error}
        renderOverlay={(activeId) => {
          const c = activeId ? cards.find((x) => x.id === activeId) : null;
          return c ? (
            <div className="w-64 rotate-1 shadow-xl">
              <PartnerCard card={c} staleDays={staleDays} isDragging={false} onOpen={() => {}} />
            </div>
          ) : null;
        }}
        renderCard={(c, { isDragging, dragHandleProps }) => (
          <PartnerCard
            card={c}
           
            staleDays={staleDays}
            dragHandleProps={dragHandleProps}
            isDragging={isDragging}
            onOpen={() => onOpen(c.id)}
          />
        )}
      />
    </div>
  );
}
