import { useMemo, type ReactNode } from "react";
import { useRevalidator } from "react-router";
import { useToast } from "~/components/ui/toast";
import { boardPolicy } from "~/projects/lib/board-policy";
import type { DragEndEvent } from "@dnd-kit/core";
import { ChevronsRight } from "lucide-react";
import { KanbanBoard, type KanbanColumn } from "~/components/board/KanbanBoard";
import { BOARD_TITLE_CLASS, boardTitleStyle } from "~/components/board/status-accent";
import { Tooltip } from "~/components/ui/floating";
import { usePersistedState } from "~/hooks/usePersistedState";
import { cn } from "~/lib/cn";
import { TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import { applyFilters } from "../state";
import { useDueFilter, useSidePanel } from "../hooks";
import { useRegisterTaskOrder } from "../task-order";
import { offeringNames } from "../offerings";
import { InlineAdd } from "../board/InlineAdd";
import { MilestoneBanner } from "../board/MilestoneBanner";
import { setMilestoneCheck } from "../timeline/actions";
import { WrapUpBanner } from "../board/WrapUpBanner";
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

type Item = { key: string; task: ProgressTask; groupKey: string };

const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";

const SHELL = "flex-shrink-0 border border-transparent rounded-os-item bg-os-card flex flex-col";
const LIST =
  "flex flex-col gap-1.5 p-2 pt-1 md:min-h-[240px] md:max-h-[calc(100vh-18rem)] md:overflow-y-auto";
const GROUP_SHELL = "w-full md:min-w-[9.5rem] md:flex-1 md:basis-0";

const HEADER = "flex items-center gap-2 px-3 pt-2.5 pb-1.5";

function columnTitle(label: string, count: number, status: TaskStatus | null, collapsed = false) {
  const accent = status ? statusAccentFor(status) : null;
  return (
    <span className={cn("flex min-w-0 items-baseline gap-2", collapsed && "md:flex-col-reverse md:items-center")}>
      <span
        className={cn(
          "truncate text-sm font-bold text-foreground",
          accent && BOARD_TITLE_CLASS,
          collapsed && "md:[writing-mode:vertical-rl]",
        )}
        style={accent ? { ...boardTitleStyle(accent), color: undefined } : undefined}
      >
        {label}
      </span>
      <span className="shrink-0 text-[13px] font-medium tabular-nums text-muted-foreground" data-testid={collapsed ? "backlog-count" : undefined}>
        {count}
      </span>
    </span>
  );
}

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

  const scoped = useMemo(
    () => scopeByDue(sprintTasks(applyFilters(items, filters, data.todayMs), selected)),
    [items, filters, data.todayMs, selected, scopeByDue],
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

  const toggleLabel = railOpen ? "Collapse backlog" : "Expand backlog";
  columns.push({
    id: RAIL_KEY,
    title: railOpen ? columnTitle("Backlog", railTasks.length, "Backlog") : null,
    className: cn(
      SHELL,
      "w-full overflow-clip md:motion-safe:transition-[width] md:motion-safe:duration-200 md:motion-safe:ease-out",
      railOpen ? "md:w-64" : "md:w-11",
    ),
    headerClassName: railOpen ? HEADER : "flex flex-1 p-1",
    headerExtra: (
      <Tooltip content={toggleLabel}>
        <button
          type="button"
          aria-label={toggleLabel}
          aria-expanded={railOpen}
          aria-description={`${railTasks.length} ${railTasks.length === 1 ? "task" : "tasks"}`}
          onClick={() => setRailOpen(!railOpen)}
          className={cn(
            "flex shrink-0 items-center gap-2 rounded-os-item text-muted-foreground hover:bg-os-container focus-visible:outline-2 focus-visible:outline-offset-[-2px]",
            railOpen
              ? "-my-0.5 size-6 justify-center touch:-my-2.5 touch:size-10"
              : "min-h-[40px] w-full px-2 md:flex-col md:gap-4 md:px-0 md:pt-2",
          )}
        >
          <ChevronsRight
            className={cn("size-4 motion-safe:transition-transform motion-safe:duration-200", railOpen && "rotate-180")}
            aria-hidden
          />
          {!railOpen && columnTitle("Backlog", railTasks.length, "Backlog", true)}
        </button>
      </Tooltip>
    ),
    cards: railOpen ? toItems(railTasks, RAIL_KEY) : [],
    listClassName: railOpen ? cn(LIST, "md:min-w-[calc(16rem-2px)]") : "hidden",
  });

  for (const group of groups) {
    const addable = canEdit && group.status !== "Cancelled";
    columns.push({
      id: group.key,
      title: columnTitle(group.label, group.cards.length, group.status),
      className: cn(SHELL, GROUP_SHELL),
      headerClassName: HEADER,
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
  if (wrapUp && !wrapDismissed) {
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
            parentIsOffering={boardKind === "EducationBoard"}
            emptyParentLabel={boardKind === "Standard" ? "No story" : null}
            selected={item.task.id === openTaskId}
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
