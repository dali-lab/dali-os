import { Ban } from "lucide-react";
import { Tooltip } from "~/components/ui/floating";
import { Pill } from "~/components/ui/Pill";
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
  compact = false,
  className,
}: {
  blockers: readonly DependencyNode[];
  iconOnly?: boolean;
  /** Says only "Blocked" until the screen is wide; the tooltip names the task either way. */
  compact?: boolean;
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
        className={cn("inline-flex min-w-0 max-w-full shrink-0 rounded-full", className)}
      >
        {iconOnly ? (
          <Ban aria-hidden className="size-icon-sm shrink-0 text-os-danger" />
        ) : (
          <Pill tone="danger" className="min-w-0 max-w-full">
            <Ban aria-hidden className="size-icon-sm shrink-0" />
            <span className="truncate">
              {compact ? (
                <>
                  Blocked<span className="hidden 2xl:inline">{label.slice("Blocked".length)}</span>
                </>
              ) : (
                label
              )}
            </span>
          </Pill>
        )}
      </span>
    </Tooltip>
  );
}
