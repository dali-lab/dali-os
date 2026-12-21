import { useMemo, type ReactNode } from "react";
import { useRevalidator } from "react-router";
import { useToast } from "~/components/ui/toast";
import { boardPolicy } from "~/projects/lib/board-policy";
import type { DragEndEvent } from "@dnd-kit/core";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { KanbanBoard, type KanbanColumn } from "~/components/board/KanbanBoard";
import { BOARD_TITLE_CLASS, boardTitleStyle } from "~/components/board/status-accent";
import { Tooltip } from "~/components/ui/floating";
import { usePersistedState } from "~/hooks/usePersistedState";
import { cn } from "~/lib/cn";
import { TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import { applyFilters } from "../state";
import { useDependencyIndex } from "../dependencies";
import { useDueFilter, useSidePanel } from "../hooks";
import { useRegisterTaskOrder } from "../task-order";
import { offeringNames } from "../offerings";
import { InlineAdd } from "../board/InlineAdd";
import { MilestoneBanner } from "../board/MilestoneBanner";
import { setMilestoneCheck } from "../timeline/actions";
import { WrapUpBanner } from "../board/WrapUpBanner";
import { CheckInBanner } from "../board/CheckInBanner";
import { useAttention } from "../attention";
import { BoardTaskCard, statusAccentFor } from "../board/BoardTaskCard";
import { useBoardActions } from "../board/useBoardActions";
import {
  RAIL_KEY,
  buildGroups,
  effectiveGroup,
  overlapsSprint,
  planDrop,
  sprintTasks,
  wrapUpDismissKey,
  wrapUpFor,
  type BoardGroup,
} from "../board/model";
import type { ProgressTask } from "../types";
import type { BoardViewProps } from "./props";
import { ArchivedTag } from "../ArchivedTag";

type Item = { key: string; task: ProgressTask; groupKey: string };

const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";

const SHELL = "flex-shrink-0 border border-transparent rounded-os-item bg-os-card flex flex-col";
const LIST =
  "flex flex-col gap-1.5 p-2 pt-1 md:min-h-[240px] md:max-h-[calc(100vh-18rem)] md:overflow-y-auto";
const GROUP_SHELL = "w-full md:min-w-[9.5rem] md:flex-1 md:basis-0";

export function BoardView({ allTasks, sprint, filters, display, openTask }: BoardViewProps) {
  const { data, boardKind, options, canEdit, currentUserId, projectId } = useProgress();
  const revalidator = useRevalidator();
  const toast = useToast();
  const actions = useBoardActions(allTasks, sprint.selected);
  const { items } = actions;
  const kind = effectiveGroup(display.group, boardKind);
  const selected = sprint.selected;
  const { scope: scopeByDue } = useDueFilter();
  const { panel } = useSidePanel();
  const openTaskId = panel?.type === "task" ? panel.id : null;
  const offerings = useMemo(
    () => (options.offerings ?? []).filter((o) => o.thisTerm).map((o) => ({ id: o.id, name: o.name })),
    [options.offerings],
  );
  const offeringLookup = useMemo(() => offeringNames(options.offerings), [options.offerings]);

  const [railOpen, setRailOpen] = usePersistedState(`dali.progress.rail.${projectId}`, false, isBoolean);
  const [wrapDismissed, setWrapDismissed] = usePersistedState(
    wrapUpDismissKey(projectId, selected?.startsOn ?? 0),
    false,
    isBoolean,
  );

  const dependencyIndex = useDependencyIndex();
  const attention = useAttention();
  const scoped = useMemo(
    () =>
      scopeByDue(
        sprintTasks(applyFilters(items, filters, data.todayMs, dependencyIndex, attention?.attentionIds), selected),
      ),
    [items, filters, data.todayMs, dependencyIndex, attention, selected, scopeByDue],
  );
  const groupOfferings = useMemo(() => {
    const linked = new Set(scoped.map((t) => t.offeringId).filter((id): id is string => !!id));
    const extra = [...linked].filter((id) => !offerings.some((o) => o.id === id) && offeringLookup.has(id));
    return [...offerings, ...extra.map((id) => ({ id, name: offeringLookup.get(id)! }))];
  }, [offerings, offeringLookup, scoped]);
  const groups = useMemo(
    () =>
      buildGroups({
        tasks: scoped,
        kind,
        showEmpty: display.showEmptyGroups,
        showDone: display.showDone,
        hiddenWhenOff: boardPolicy(boardKind).display.hiddenWhenOff,
        stories: options.stories,
        offerings: groupOfferings,
        members: data.members,
      }),
    [scoped, kind, boardKind, display.showEmptyGroups, display.showDone, options.stories, groupOfferings, data.members],
  );
  const railTasks = useMemo(
    () => items.filter((t) => t.status === "Backlog").sort((a, b) => a.position - b.position),
    [items],
  );
  const visibleOrder = useMemo(
    () => [...(railOpen ? railTasks : []), ...groups.flatMap((g) => g.cards)].map((t) => t.id),
    [railOpen, railTasks, groups],
  );
  useRegisterTaskOrder(visibleOrder);
  const wrapUp = useMemo(
    () =>
      wrapUpFor({
        tasks: items,
        sprints: sprint.sprints,
        selected,
        isCurrent: sprint.isCurrent,
        todayMs: data.todayMs,
      }),
    [items, sprint.sprints, selected, sprint.isCurrent, data.todayMs],
  );
  const milestones =
    boardKind === "Standard" && selected ? data.labMilestones.filter((m) => overlapsSprint(m, selected)) : [];

  const parentTitle = (t: ProgressTask) =>
    boardKind === "Standard"
      ? (options.stories.find((s) => s.id === t.storyId)?.title ?? null)
      : boardKind === "EducationBoard" && t.offeringId
        ? (offeringLookup.get(t.offeringId) ?? null)
        : null;

  const attentionFor = (id: string) => {
    const reason = attention?.reasons.get(id)?.[0];
    return attention && reason ? { reason, nowMs: attention.nowMs } : null;
  };

  const toItems = (tasks: ProgressTask[], groupKey: string): Item[] =>
    tasks.map((task) => ({ key: `${groupKey}|${task.id}`, task, groupKey }));

  function idsFor(groupKey: string): string[] {
    if (groupKey === RAIL_KEY) return railTasks.map((t) => t.id);
    return groups.find((g) => g.key === groupKey)?.cards.map((t) => t.id) ?? [];
  }

  function handleDragEnd(event: DragEndEvent) {
    if (!canEdit || !event.over) return;
    const drag = event.active.data.current as { taskId?: string; fromKey?: string } | undefined;
    const toKey = String(event.over.id);
    if (!drag?.taskId || !drag.fromKey) return;
    if (toKey !== RAIL_KEY && !groups.some((g) => g.key === toKey)) return;
    const task = items.find((t) => t.id === drag.taskId);
    if (!task) return;
    const plan = planDrop({ kind, task, fromKey: drag.fromKey, toKey });
    if (plan) actions.drop(task, plan, idsFor(toKey));
  }

  function addChips(group: BoardGroup): string[] {
    const chips: string[] = [];
    if (selected) chips.push(`Sprint ${selected.number}`);
    chips.push(TASK_STATUS_LABELS[addStatus(group)]);
    if ((group.kind === "story" || group.kind === "offering") && group.value) chips.push(group.label);
    const owners = addOwners(group);
    if (owners[0]) chips.push(owners[0] === currentUserId ? "You" : group.label);
    return chips;
  }
  function addStatus(group: BoardGroup): TaskStatus {
    return group.status ?? "Todo";
  }
  function addOwners(group: BoardGroup): string[] {
    if (group.kind === "owner") return group.value ? [group.value] : [];
    return [currentUserId];
  }

  const columns: KanbanColumn<Item>[] = [];

  const railCount = railTasks.length;
  columns.push(
    railOpen
      ? {
          id: RAIL_KEY,
          title: "Backlog",
          className: cn(SHELL, "w-full md:w-64"),
          cards: toItems(railTasks, RAIL_KEY),
          count: railCount,
          headerExtra: (
            <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
              <span>{railCount}</span>
              <Tooltip content="Collapse backlog">
                <button
                  type="button"
                  aria-label="Collapse backlog"
                  onClick={() => setRailOpen(false)}
                  className="rounded p-0.5 hover:bg-os-container touch:p-[12px]"
                >
                  <ChevronsLeft className="h-4 w-4" aria-hidden />
                </button>
              </Tooltip>
            </div>
          ),
          listClassName: LIST,
        }
      : {
          id: RAIL_KEY,
          title: null,
          className: cn(SHELL, "w-full md:w-11"),
          headerClassName: "hidden items-center justify-center px-1 py-2 md:flex",
          headerExtra: (
            <Tooltip content="Expand backlog">
              <button
                type="button"
                aria-label="Expand backlog"
                onClick={() => setRailOpen(true)}
                className="rounded p-0.5 text-muted-foreground hover:bg-os-container"
              >
                <ChevronsRight className="h-4 w-4" aria-hidden />
              </button>
            </Tooltip>
          ),
          cards: [],
          listClassName: "flex flex-1 flex-row items-center gap-2 p-1 md:flex-col md:p-2 md:py-3",
          renderEmpty: () => (
            <button
              type="button"
              onClick={() => setRailOpen(true)}
              className="flex min-h-[40px] w-full items-center gap-2 rounded-os-item px-2 text-muted-foreground hover:text-foreground md:min-h-0 md:w-auto md:flex-col md:px-0"
            >
              <span className="text-xs font-medium tabular-nums" data-testid="backlog-count">
                {railCount}
              </span>
              <span className="whitespace-nowrap text-sm md:[writing-mode:vertical-rl]">Backlog</span>
            </button>
          ),
        },
  );

  for (const group of groups) {
    const accent = group.status ? statusAccentFor(group.status) : null;
    const addable = canEdit && group.status !== "Cancelled" && !group.archived;
    columns.push({
      id: group.key,
      title: (
        <span className="flex min-w-0 items-baseline gap-2">
          <span
            className={cn("truncate text-sm font-bold text-foreground", accent && BOARD_TITLE_CLASS)}
            style={accent ? { ...boardTitleStyle(accent), color: undefined } : undefined}
          >
            {group.label}
          </span>
          {group.archived && <ArchivedTag />}
          <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">{group.cards.length}</span>
        </span>
      ),
      className: cn(SHELL, GROUP_SHELL),
      headerClassName: "flex items-center gap-2 px-3 pt-2.5 pb-1.5",
      headerExtra: false,
      cards: toItems(group.cards, group.key),
      listClassName: LIST,
      listFooter: addable ? (
        <InlineAdd
          chips={addChips(group)}
          onAdd={(title) =>
            actions.addTask({
              title,
              status: addStatus(group),
              storyId: group.kind === "story" ? group.value : null,
              offeringId: group.kind === "offering" ? group.value : null,
              ownerIds: addOwners(group),
            })
          }
        />
      ) : null,
    });
  }

  const banners: ReactNode[] = [];
  if (attention && sprint.isCurrent && !wrapDismissed) {
    banners.push(
      <CheckInBanner
        key="check-in"
        wrapUp={wrapUp}
        view={attention}
        anchor={data.anchor}
        editable={canEdit}
        onDismiss={() => setWrapDismissed(true)}
        onToBacklog={actions.toBacklog}
        onSplit={actions.split}
      />,
    );
  } else if (!attention && wrapUp && !wrapDismissed) {
    banners.push(
      <WrapUpBanner
        key="wrap-up"
        wrapUp={wrapUp}
        anchor={data.anchor}
        editable={canEdit}
        onDismiss={() => setWrapDismissed(true)}
        onToBacklog={actions.toBacklog}
        onSplit={actions.split}
      />,
    );
  }
  const toggleCheck = (itemId: string, done: boolean) =>
    setMilestoneCheck(projectId, itemId, done)
      .then(() => revalidator.revalidate())
      .catch((e: unknown) => {
        toast.error(e instanceof Error ? e.message : "That item could not be saved.");
        throw e;
      });
  for (const m of milestones) {
    banners.push(<MilestoneBanner key={m.id} milestone={m} onToggleCheck={canEdit ? toggleCheck : undefined} />);
  }

  return (
    <div data-view="board" className="flex min-w-0 flex-col gap-3">
      {banners}
      <KanbanBoard<Item>
        id="progress-board"
        columns={columns}
        getCardId={(item) => item.key}
        getCardData={(item) => ({ taskId: item.task.id, fromKey: item.groupKey })}
        draggable={canEdit}
        onDragEnd={handleDragEnd}
        error={actions.error}
        emptyLabel={null}
        renderCard={(item, { isDragging, dragHandleProps }) => (
          <BoardTaskCard
            task={item.task}
            groupKind={item.groupKey === RAIL_KEY ? "status" : kind}
            fields={display.cardFields}
            todayMs={data.todayMs}
            parentTitle={parentTitle(item.task)}
            parentArchived={boardKind === "Standard" && !!options.stories.find((s) => s.id === item.task.storyId)?.archived}
            parentIsOffering={boardKind === "EducationBoard"}
            emptyParentLabel={boardKind === "Standard" ? "No story" : null}
            selected={item.task.id === openTaskId}
            attention={attentionFor(item.task.id)}
            sprintStart={item.task.sprintStartsOn ?? selected?.startsOn ?? null}
            sprints={sprint.sprints}
            members={data.members}
            editable={canEdit}
            isDragging={isDragging}
            dragHandleProps={dragHandleProps}
            onOpen={() => openTask(item.task.id)}
            onStatusChange={(status) =>
              actions.moveToStatus(
                item.task,
                status,
                scoped.filter((t) => t.status === status && t.id !== item.task.id).map((t) => t.id),
              )
            }
          />
        )}
      />
    </div>
  );
}
