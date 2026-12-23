import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { TASK_STATUSES, TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { ArchivedTag } from "./ArchivedTag";

export const PROPERTY_CHIP =
  "inline-flex h-7 items-center justify-start gap-1.5 rounded-lg border border-os-container bg-transparent px-2.5 text-[13px] font-semibold leading-4 text-os-fg transition-colors hover:bg-os-well disabled:opacity-60";

const STATUS_DOT: Record<TaskStatus, string> = {
  Backlog: "bg-[var(--os-status-backlog-dot,var(--os-status-backlog-edge))]",
  Todo: "bg-[var(--os-status-todo-edge)]",
  InProgress: "bg-[var(--os-status-progress-edge)]",
  InReview: "bg-[var(--os-status-review-edge)]",
  Done: "bg-[var(--os-status-done-edge)]",
  Cancelled: "bg-[var(--os-status-cancelled-edge)]",
};

export function StatusDot({ status, size = "md" }: { status: TaskStatus | null; size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block shrink-0 rounded-full",
        size === "sm" ? "h-1.5 w-1.5" : "h-2 w-2",
        status ? STATUS_DOT[status] : "bg-muted-foreground",
      )}
    />
  );
}

export function StatusPill({ status, label }: { status: TaskStatus; label: string }) {
  return (
    <Pill size="sm">
      <StatusDot status={status} />
      {label}
    </Pill>
  );
}

export function StatusText({ status, label = TASK_STATUS_LABELS[status] }: { status: TaskStatus; label?: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <StatusDot status={status} />
      {label}
    </span>
  );
}

export const TASK_STATUS_OPTIONS = TASK_STATUSES.map((value) => ({
  value,
  label: TASK_STATUS_LABELS[value],
  icon: <StatusDot status={value} />,
}));

export function StatusChipLabel({ status }: { status: TaskStatus }) {
  return (
    <>
      <StatusDot status={status} />
      {TASK_STATUS_LABELS[status]}
    </>
  );
}

export function ParentChipLabel({
  story,
  epic,
  archived = false,
}: {
  story: string | null;
  epic: string | null;
  archived?: boolean;
}) {
  if (!story) {
    if (!epic) return <span className="font-normal text-os-muted">Part of</span>;
    return (
      <>
        <span className="truncate">{epic}</span>
        {archived && <ArchivedTag />}
      </>
    );
  }
  return (
    <>
      <span aria-hidden className="h-[13px] w-[3px] shrink-0 rounded-full bg-[var(--os-story-edge)]" />
      <span className="truncate">{story}</span>
      {epic && <span className="shrink-0 text-xs font-normal text-os-muted">in {epic}</span>}
      {archived && <ArchivedTag />}
    </>
  );
}
