import { Ban } from "lucide-react";
import { Tooltip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { blockedLabel, type DependencyNode } from "~/projects/lib/blocked";
import { TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { StatusDot } from "./PropertyChip";

function statusText(status: string): string {
  return TASK_STATUS_LABELS[status as TaskStatus] ?? status;
}

export function BlockedMark({
  blockers,
  iconOnly = false,
  className,
}: {
  blockers: readonly DependencyNode[];
  iconOnly?: boolean;
  className?: string;
}) {
  const label = blockedLabel(blockers);
  if (!label) return null;
  return (
    <Tooltip
      variant="rich"
      content={
        <span className="flex flex-col gap-1">
          <span className="font-semibold">Waiting on</span>
          <ul className="flex flex-col gap-0.5">
            {blockers.map((b) => (
              <li key={b.id} className="flex items-center gap-1.5">
                <StatusDot status={b.status as TaskStatus} size="sm" />
                <span>
                  {b.title}
                  <span className="text-muted-foreground"> · {statusText(b.status)}</span>
                </span>
              </li>
            ))}
          </ul>
        </span>
      }
    >
      <span
        data-blocked-mark
        role="note"
        tabIndex={0}
        aria-label={label}
        className={cn(
          "inline-flex max-w-full shrink-0 items-center gap-1 rounded-full bg-[var(--os-role-red-fill)] text-[var(--os-role-red-ink)]",
          iconOnly ? "p-1" : "px-2 py-0.5 text-xs font-medium",
          className,
        )}
      >
        <Ban aria-hidden className="size-icon-sm shrink-0" />
        {!iconOnly && <span className="truncate">{label}</span>}
      </span>
    </Tooltip>
  );
}
