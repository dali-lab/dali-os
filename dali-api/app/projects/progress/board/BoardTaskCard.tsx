import { CalendarDays } from "lucide-react";
import { Menu, MenuItem, Tooltip } from "~/components/ui/floating";
import { Avatar } from "~/components/ui/Avatar";
import { BoardCard, BoardCardChip, BoardCardMeta, BoardCardMetaRow } from "~/components/board/BoardCard";
import { osStatusAccent, type OsStatusToken } from "~/components/board/status-accent";
import { TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { cn } from "~/lib/cn";
import type { CardFields } from "../state";
import type { ProgressMember, ProgressTask } from "../types";
import { carryLabel, deadlineChip, type BoardGroupKind } from "./model";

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
          <MenuItem key={s} checked={s === status} onSelect={() => onChange(s)}>
            {TASK_STATUS_LABELS[s]}
          </MenuItem>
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
  storyTitle,
  sprintNumber,
  members,
  editable,
  isDragging,
  dragHandleProps,
  onOpen,
  onStatusChange,
}: {
  task: ProgressTask;
  groupKind: BoardGroupKind;
  fields: CardFields;
  todayMs: number;
  storyTitle: string | null;
  sprintNumber: number | null;
  members: readonly ProgressMember[];
  editable: boolean;
  isDragging: boolean;
  dragHandleProps: Record<string, unknown>;
  onOpen: () => void;
  onStatusChange: (status: TaskStatus) => void;
}) {
  const chip = <StatusChip status={task.status} editable={editable} onChange={onStatusChange} />;
  const statusInParent = groupKind === "story" && fields.parent;
  const showStatusChip = groupKind !== "status";
  const parent = statusInParent ? chip : fields.parent && groupKind !== "story" ? storyTitle : null;
  const deadline = fields.deadline ? deadlineChip(task, todayMs) : null;
  const carry = fields.carry ? carryLabel(task, sprintNumber) : null;

  return (
    <BoardCard
      accentEdge={statusAccentFor(task.status).edge}
      dragHandleProps={dragHandleProps}
      isDragging={isDragging}
      onOpen={onOpen}
      testId="progress-card"
    >
      {parent && <div className="mb-1 truncate text-xs text-muted-foreground">{parent}</div>}
      <div className="text-foreground">{task.title}</div>
      <BoardCardMetaRow>
        {showStatusChip && !statusInParent && chip}
        {carry && (
          <BoardCardChip tone={carry.heavy ? "warn" : "neutral"} title="Moved from an earlier sprint">
            {carry.label}
          </BoardCardChip>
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
