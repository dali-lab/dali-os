import { CalendarDays } from "lucide-react";
import { Menu, Tooltip } from "~/components/ui/floating";
import { Avatar } from "~/components/ui/Avatar";
import { BoardCard, BoardCardChip, BoardCardMeta, BoardCardMetaRow } from "~/components/board/BoardCard";
import { osStatusAccent, type OsStatusToken } from "~/components/board/status-accent";
import { TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { cn } from "~/lib/cn";
import type { TaskReason } from "~/projects/lib/attention";
import { AttentionChip } from "../AttentionChip";
import type { CardFields } from "../state";
import type { FlatSprint } from "../sprints";
import type { ProgressMember, ProgressTask } from "../types";
import { carryLabel, deadlineChip, type BoardGroupKind } from "./model";
import { ArchivedTag } from "../ArchivedTag";
import { BlockedMark } from "../BlockedMark";
import { StatusMenuItem } from "../StatusMenuItem";
import { useBlockers } from "../dependencies";

const TOKENS: Record<TaskStatus, OsStatusToken> = {
  Backlog: "backlog",
  Todo: "todo",
  InProgress: "progress",
  InReview: "review",
  Done: "done",
  Cancelled: "cancelled",
};

export const statusAccentFor = (status: TaskStatus) => osStatusAccent(TOKENS[status]);

const CHIP_STATUSES: TaskStatus[] = ["Todo", "InProgress", "InReview", "Done", "Cancelled"];

export function StatusChip({
  status,
  editable,
  onChange,
}: {
  status: TaskStatus;
  editable: boolean;
  onChange: (next: TaskStatus) => void;
}) {
  const label = TASK_STATUS_LABELS[status];
  const body = (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: statusAccentFor(status).dot }} />
      {label}
    </span>
  );
  if (!editable) return body;
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <span onClick={stop} onKeyDown={stop} onMouseDown={stop} onTouchStart={stop}>
      <Menu
        ariaLabel="Change status"
        trigger={
          <button
            type="button"
            aria-label={`Status: ${label}`}
            className="rounded px-0.5 hover:bg-os-container"
          >
            {body}
          </button>
        }
      >
        {CHIP_STATUSES.map((s) => (
          <StatusMenuItem key={s} status={s} label={TASK_STATUS_LABELS[s]} checked={s === status} onSelect={() => onChange(s)} />
        ))}
      </Menu>
    </span>
  );
}

export function BoardTaskCard({
  task,
  groupKind,
  fields,
  todayMs,
  parentTitle,
  parentArchived = false,
  parentIsOffering = false,
  emptyParentLabel = null,
  selected = false,
  sprintStart,
  sprints,
  members,
  editable,
  isDragging,
  dragHandleProps,
  onOpen,
  onStatusChange,
  attention = null,
}: {
  attention?: { reason: TaskReason; nowMs: number } | null;
  task: ProgressTask;
  groupKind: BoardGroupKind;
  fields: CardFields;
  todayMs: number;
  parentTitle: string | null;
  parentArchived?: boolean;
  parentIsOffering?: boolean;
  emptyParentLabel?: string | null;
  selected?: boolean;
  sprintStart: number | null;
  sprints: readonly FlatSprint[];
  members: readonly ProgressMember[];
  editable: boolean;
  isDragging: boolean;
  dragHandleProps: Record<string, unknown>;
  onOpen: () => void;
  onStatusChange: (status: TaskStatus) => void;
}) {
  const blockers = useBlockers()(task.id);
  const chip = <StatusChip status={task.status} editable={editable} onChange={onStatusChange} />;
  const parentGrouped = groupKind === "story" || groupKind === "offering";
  const statusInParent = parentGrouped && fields.parent;
  const showStatusChip = groupKind !== "status";
  const offeringParent = parentIsOffering && !statusInParent;
  const parent = statusInParent ? chip : fields.parent && !parentGrouped ? (parentTitle ?? emptyParentLabel) : null;
  const parentEmpty = !statusInParent && !parentTitle;
  const deadline = fields.deadline ? deadlineChip(task, todayMs) : null;
  const carry = fields.carry ? carryLabel(task, sprintStart, sprints) : null;

  return (
    <BoardCard
      selected={selected}
      dragHandleProps={dragHandleProps}
      isDragging={isDragging}
      onOpen={onOpen}
      testId="progress-card"
      attention={!!attention}
    >
      <div className={cn("text-sm leading-snug text-foreground [overflow-wrap:anywhere]", task.status === "Done" && "text-os-grey")}>{task.title}</div>
      {blockers.length > 0 && (
        <div className="mt-1.5 flex">
          <BlockedMark blockers={blockers} />
        </div>
      )}
      <BoardCardMetaRow>
        {parent && (
          <span
            data-parent={offeringParent ? "offering" : parentEmpty ? "none" : "story"}
            className={cn(
              "min-w-0 truncate",
              statusInParent
                ? ""
                : parentEmpty
                  ? "text-muted-foreground"
                  : offeringParent
                    ? "font-semibold text-[var(--area,var(--color-os-accent))]"
                    : "font-semibold text-[var(--os-story-title)]",
            )}
          >
            {parent}
          </span>
        )}
        {parent && !statusInParent && !parentEmpty && parentArchived && <ArchivedTag />}
        {showStatusChip && !statusInParent && chip}
        {carry && (
          <BoardCardChip tone={carry.heavy ? "warn" : "neutral"} title="Moved from an earlier sprint">
            {carry.label}
          </BoardCardChip>
        )}
        {attention && attention.reason !== "carried" && (
          <AttentionChip reason={attention.reason} task={task} nowMs={attention.nowMs} />
        )}
        {deadline && (
          <BoardCardMeta
            icon={<CalendarDays aria-hidden className="h-3.5 w-3.5" />}
            className={cn(
              deadline.tone === "late" && "text-destructive",
              deadline.tone === "soon" && "text-os-amber",
            )}
          >
            {deadline.label}
          </BoardCardMeta>
        )}
        {fields.owner && task.assignees.length > 0 && (
          <Tooltip content={task.assignees.map((a) => a.name).join(", ")}>
            <span className="ml-auto inline-flex -space-x-1">
              {task.assignees.slice(0, 3).map((a) => (
                <Avatar
                  key={a.id}
                  name={a.name}
                  photoUrl={members.find((m) => m.id === a.id)?.photoUrl ?? null}
                  size="xs"
                />
              ))}
            </span>
          </Tooltip>
        )}
      </BoardCardMetaRow>
    </BoardCard>
  );
}
