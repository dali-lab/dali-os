import { Pill, StatusMark } from "~/components/ui/Pill";
import type { StatusMeaning } from "~/lib/status-meaning";
import { TASK_STATUSES, TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { ArchivedTag } from "./ArchivedTag";

export const PROPERTY_CHIP =
  "inline-flex h-7 items-center justify-start gap-1.5 rounded-lg border border-border bg-transparent px-2.5 text-sm font-semibold leading-4 text-foreground transition-colors hover:bg-os-well disabled:opacity-60";

export const TASK_STATUS_MEANING: Record<TaskStatus, StatusMeaning> = {
  Backlog: "unset",
  Todo: "queued",
  InProgress: "active",
  InReview: "waiting",
  Done: "done",
  Cancelled: "stopped",
};

export function StatusDot({ status, size = "md" }: { status: TaskStatus | null; size?: "sm" | "md" }) {
  return <StatusMark meaning={status ? TASK_STATUS_MEANING[status] : "unset"} className={size === "sm" ? "h-[6px] w-[6px]" : undefined} />;
}

export function StatusPill({ status, label }: { status: TaskStatus; label: string }) {
  return <Pill dot={TASK_STATUS_MEANING[status]}>{label}</Pill>;
}

export function TaskStatusPill({ status }: { status: TaskStatus }) {
  return <StatusPill status={status} label={TASK_STATUS_LABELS[status]} />;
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
