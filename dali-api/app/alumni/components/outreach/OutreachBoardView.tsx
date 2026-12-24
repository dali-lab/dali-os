import { useMemo } from "react";
import type { DragEndEvent } from "@dnd-kit/core";
import { KanbanBoard, type KanbanColumn } from "~/components/board/KanbanBoard";
import { BOARD_TITLE_CLASS, boardTitleStyle } from "~/components/board/status-accent";
import { Avatar } from "~/components/ui/Avatar";
import { cn } from "~/lib/cn";
import { useProgress } from "~/projects/progress/context";
import { statusAccentFor } from "~/projects/progress/board/BoardTaskCard";
import { useBoardActions } from "~/projects/progress/board/useBoardActions";
import { useNewTask } from "~/projects/progress/new-task";
import { applyFilters } from "~/projects/progress/state";
import type { ProgressViewProps } from "~/projects/progress/views/props";
import type { ProgressTask } from "~/projects/progress/types";
import {
  alumNameOf,
  buildOutreachGroups,
  filledCount,
  formatInitiativeDates,
  openSlots,
  planOutreachDrop,
  roleSlots,
  type OpenRole,
  type OutreachGroup,
  type OutreachGroupKind,
  type OutreachInitiative,
} from "~/alumni/lib/outreach-model";
import { EmptyColumnCard, EmptyInitiativeColumn } from "./OutreachEmpty";
import { OpenRoleCard } from "./OpenRoleCard";
import { OutreachCard } from "./OutreachCard";
import { useOutreach } from "./outreach-context";
import { ArchivedTag } from "~/projects/progress/ArchivedTag";

type Item =
  | { key: string; type: "card"; task: ProgressTask; groupKey: string }
  | { key: string; type: "role"; openRole: OpenRole; groupKey: string };

const SHELL = "flex-shrink-0 border border-transparent rounded-os-item bg-os-card flex flex-col";
const LIST = "flex flex-col gap-2 p-2 min-h-[240px] max-h-[calc(100vh-18rem)] overflow-y-auto";

export const INITIATIVE_DROP_MESSAGE = "A card stays in its initiative. Move it to another status or owner instead.";

function groupKind(group: string): OutreachGroupKind {
  return group === "initiative" || group === "owner" ? group : "status";
}

function InitiativeHeader({ initiative, count }: { initiative: OutreachInitiative; count: number }) {
  const dates = formatInitiativeDates(initiative);
  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-medium text-foreground">{initiative.title}</span>
          {initiative.archived && <ArchivedTag />}
        </span>
        <span className="shrink-0 rounded-full bg-os-raised px-2 py-0.5 text-xs font-medium tabular-nums text-foreground">{count}</span>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {dates && <span>{dates}</span>}
        {initiative.ownerName && (
          <span className="ml-auto inline-flex items-center gap-1">
            <Avatar name={initiative.ownerName} photoUrl={null} size="xs" />
            <span className="max-w-[7rem] truncate">{initiative.ownerName}</span>
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-1">
        {initiative.roles.filter((r) => initiative.archived || !r.archived).map((r) => {
          const open = openSlots(r.slots, r.done);
          return (
            <span
              key={r.id}
              data-role-chip={open === 0 ? "filled" : "open"}
              className={cn(
                "rounded-full border px-2 py-0.5 text-xs",
                open === 0 ? "border-transparent bg-os-green/15 text-os-green" : "border-dashed border-os-container text-muted-foreground",
              )}
            >
              {r.title} {filledCount(r.slots, r.done)}/{roleSlots(r.slots)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function OutreachBoardView({ allTasks, filters, display, openTask }: ProgressViewProps) {
  const { data, canEdit } = useProgress();
  const { initiatives, alumni } = useOutreach();
  const newTask = useNewTask();
  const actions = useBoardActions(allTasks, null);
  const { items } = actions;
  const kind = groupKind(display.group);

  const scoped = useMemo(() => applyFilters(items, filters, data.todayMs), [items, filters, data.todayMs]);
  const groups = useMemo(
    () =>
      buildOutreachGroups({
        tasks: scoped,
        kind,
        showDeclined: display.showDone,
        showEmpty: display.showEmptyGroups,
        initiatives,
        members: data.members,
        initiativeId: filters.initiative,
      }),
    [scoped, kind, display.showDone, display.showEmptyGroups, initiatives, data.members, filters.initiative],
  );
  const parentOf = (t: ProgressTask) => {
    const initiative = initiatives.find((i) => i.id === t.epicId);
    return { initiative, role: initiative?.roles.find((r) => r.id === t.storyId) };
  };
  const parentLabel = (t: ProgressTask) => {
    const { initiative, role } = parentOf(t);
    return [initiative?.title, role?.title].filter(Boolean).join(" · ") || null;
  };
  const parentArchived = (t: ProgressTask) => {
    const { initiative, role } = parentOf(t);
    if (kind === "initiative") return !!role?.archived && !initiative?.archived;
    return !!(role?.archived || initiative?.archived);
  };

  function cardItems(group: OutreachGroup): Item[] {
    const cards: Item[] = group.cards.map((task) => ({ key: `${group.key}|${task.id}`, type: "card", task, groupKey: group.key }));
    const roles: Item[] = group.openRoles.map((openRole) => ({
      key: `${group.key}|role|${openRole.role.id}`,
      type: "role",
      openRole,
      groupKey: group.key,
    }));
    return kind === "initiative" ? [...cards, ...roles] : [...roles, ...cards];
  }

  function handleDragEnd(event: DragEndEvent) {
    if (!canEdit || !event.over) return;
    const drag = event.active.data.current as { taskId?: string; fromKey?: string } | undefined;
    const toKey = String(event.over.id);
    if (!drag?.taskId || !drag.fromKey) return;
    const task = items.find((t) => t.id === drag.taskId);
    if (!task) return;
    if (kind === "initiative") {
      if (toKey !== drag.fromKey) actions.setError(INITIATIVE_DROP_MESSAGE);
      return;
    }
    const target = groups.find((g) => g.key === toKey);
    if (!target) return;
    const plan = planOutreachDrop({ kind, task, fromKey: drag.fromKey, toKey });
    if (!plan) return;
    const ordered = target.cards.map((t) => t.id);
    if (plan.type === "status") actions.moveToStatus(task, plan.status, ordered);
    else actions.drop(task, plan, ordered);
  }

  const columns: KanbanColumn<Item>[] = groups.map((group) => {
    const accent = group.status ? statusAccentFor(group.status) : null;
    const declinedRail = group.status === "Cancelled";
    return {
      id: group.key,
      title: group.initiative ? (
        <InitiativeHeader initiative={group.initiative} count={group.cards.length} />
      ) : accent ? (
        <span className={BOARD_TITLE_CLASS} style={boardTitleStyle(accent)}>
          {group.label}
        </span>
      ) : (
        group.label
      ),
      className: cn(SHELL, "w-full", declinedRail ? "md:w-56" : "md:w-64"),
      headerClassName: "flex items-center justify-between gap-2 px-3 py-2 rounded-t-os-item",
      headerStyle: accent ? { background: accent.fill, color: accent.ink } : undefined,
      headerExtra: group.initiative ? null : (
        <span className="shrink-0 rounded-full bg-os-raised px-2 py-0.5 text-xs font-medium tabular-nums text-foreground">
          {group.cards.length}
        </span>
      ),
      cards: cardItems(group),
      renderEmpty: group.initiative
        ? () => <EmptyInitiativeColumn initiative={group.initiative!} />
        : group.status || group.value === null
          ? () => <EmptyColumnCard />
          : undefined,
      listClassName: LIST,
    };
  });

  return (
    <div data-view="board" data-outreach-group={kind} className="flex min-w-0 flex-col gap-3">
      <KanbanBoard<Item>
        id="outreach-board"
        columns={columns}
        getCardId={(item) => item.key}
        getCardData={(item) => (item.type === "card" ? { taskId: item.task.id, fromKey: item.groupKey } : {})}
        draggable={canEdit}
        onDragEnd={handleDragEnd}
        error={actions.error}
        emptyLabel="No alumni"
        renderCard={(item, { isDragging, dragHandleProps }) =>
          item.type === "role" ? (
            <OpenRoleCard
              openRole={item.openRole}
              showInitiative={kind !== "initiative"}
              editable={canEdit}
              onAdd={() => newTask.open({ storyId: item.openRole.role.id, epicId: item.openRole.initiative.id })}
            />
          ) : (
            <OutreachCard
              task={item.task}
              alum={item.task.outreach?.alumId ? (alumni.get(item.task.outreach.alumId) ?? null) : null}
              alumName={alumNameOf(item.task, alumni)}
              parentLabel={kind === "initiative" ? item.task.title.split(" · ")[1] ?? null : parentLabel(item.task)}
              parentArchived={parentArchived(item.task)}
              fields={display.cardFields}
              groupedByStatus={kind === "status"}
              todayMs={data.todayMs}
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
          )
        }
      />
    </div>
  );
}
