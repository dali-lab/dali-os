import { Avatar } from "~/components/ui/Avatar";
import { BoardCard, BoardCardChip, BoardCardMetaRow } from "~/components/board/BoardCard";
import { Menu, Tooltip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { TASK_STATUSES, type TaskStatus } from "~/projects/lib/task-board";
import { boardPolicy } from "~/projects/lib/board-policy";
import { statusAccentFor } from "~/projects/progress/board/BoardTaskCard";
import type { CardFields } from "~/projects/progress/state";
import type { ProgressMember, ProgressTask } from "~/projects/progress/types";
import { classYearLabel, emailChip } from "~/alumni/lib/outreach-model";
import type { RosterRow } from "~/alumni/lib/roster-rows";
import { ArchivedTag } from "~/projects/progress/ArchivedTag";
import { StatusMenuItem } from "~/projects/progress/StatusMenuItem";

const POLICY = boardPolicy("AlumniOutreach");
const STATUS_CHOICES = TASK_STATUSES.filter((s) => !POLICY.rejectedStatuses.includes(s));

export function OutreachStatusChip({
  status,
  editable,
  onChange,
}: {
  status: TaskStatus;
  editable: boolean;
  onChange: (next: TaskStatus) => void;
}) {
  const label = POLICY.statusLabels[status];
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
          <button type="button" aria-label={`Status: ${label}`} className="rounded px-0.5 hover:bg-os-container">
            {body}
          </button>
        }
      >
        {STATUS_CHOICES.map((s) => (
          <StatusMenuItem key={s} status={s} label={POLICY.statusLabels[s]} checked={s === status} onSelect={() => onChange(s)} />
        ))}
      </Menu>
    </span>
  );
}

export function OutreachCard({
  task,
  alum,
  alumName,
  parentLabel,
  parentArchived = false,
  fields,
  groupedByStatus,
  todayMs,
  members,
  editable,
  isDragging,
  dragHandleProps,
  onOpen,
  onStatusChange,
}: {
  task: ProgressTask;
  alum: RosterRow | null;
  alumName: string;
  parentLabel: string | null;
  parentArchived?: boolean;
  fields: CardFields;
  groupedByStatus: boolean;
  todayMs: number;
  members: readonly ProgressMember[];
  editable: boolean;
  isDragging: boolean;
  dragHandleProps: Record<string, unknown>;
  onOpen: () => void;
  onStatusChange: (status: TaskStatus) => void;
}) {
  const chip = emailChip(task, todayMs);
  const year = classYearLabel(alum?.classYear);
  const declined = task.status === "Cancelled";
  return (
    <div className={cn(declined && "opacity-60")} data-declined={declined || undefined}>
      <BoardCard
        accentEdge={statusAccentFor(task.status).edge}
        dragHandleProps={dragHandleProps}
        isDragging={isDragging}
        onOpen={onOpen}
        testId="outreach-card"
      >
        {fields.parent && parentLabel && (
          <div className="mb-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="truncate">{parentLabel}</span>
            {parentArchived && <ArchivedTag />}
          </div>
        )}
        <div className="text-foreground">
          {alumName}
          {year && <span className="ml-1.5 text-xs text-muted-foreground">{year}</span>}
        </div>
        <BoardCardMetaRow>
          {fields.status && !groupedByStatus && (
            <OutreachStatusChip status={task.status} editable={editable} onChange={onStatusChange} />
          )}
          {fields.email && chip && (
            <BoardCardChip tone={chip.stale ? "warn" : "neutral"} title="Days since the last email">
              {chip.days === 0 ? "Emailed today" : `${chip.days}d since email`}
            </BoardCardChip>
          )}
          {alum && alum.stage !== "onboarded" && <BoardCardChip title="This alum has not finished onboarding">Not on DALI OS</BoardCardChip>}
          {fields.owner && task.assignees.length > 0 && (
            <Tooltip content={task.assignees.map((a) => a.name).join(", ")}>
              <span className="ml-auto inline-flex -space-x-1">
                {task.assignees.slice(0, 3).map((a) => (
                  <Avatar key={a.id} name={a.name} photoUrl={members.find((m) => m.id === a.id)?.photoUrl ?? null} size="xs" />
                ))}
              </span>
            </Tooltip>
          )}
        </BoardCardMetaRow>
      </BoardCard>
    </div>
  );
}
