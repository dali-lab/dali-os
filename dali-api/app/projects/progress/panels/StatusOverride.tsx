import { ChevronDown } from "lucide-react";
import { Menu, MenuItem, MenuSeparator } from "~/components/ui/floating";
import { TASK_STATUSES, TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import type { ProgressRollup } from "../types";
import { StatusChipLabel } from "../PropertyChip";
import { CHECK_SPACER, StatusMenuItem } from "../StatusMenuItem";
import { statusCaption } from "./model";

export function StatusOverride({
  rollup,
  disabled,
  hint,
  onSet,
}: {
  rollup: ProgressRollup | undefined;
  disabled: boolean;
  hint?: string;
  onSet: (next: TaskStatus | null) => void;
}) {
  const effective = rollup?.effective ?? "Backlog";
  const label = TASK_STATUS_LABELS[effective];
  return (
    <div className="flex flex-col gap-1">
      {disabled ? (
        <span className="inline-flex items-center gap-2 text-sm text-foreground">
          <StatusChipLabel status={effective} />
        </span>
      ) : (
        <Menu
          ariaLabel="Status"
          trigger={
            <button
              type="button"
              aria-label={`Status: ${label}`}
              className="inline-flex h-8 items-center gap-2 self-start rounded-md border border-border bg-background px-2.5 text-sm text-foreground hover:bg-muted/40"
            >
              <StatusChipLabel status={effective} />
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            </button>
          }
        >
          <MenuItem checked={!rollup?.override} icon={CHECK_SPACER} onSelect={() => onSet(null)}>
            From its tasks
          </MenuItem>
          <MenuSeparator />
          {TASK_STATUSES.map((s) => (
            <StatusMenuItem
              key={s}
              status={s}
              label={TASK_STATUS_LABELS[s]}
              checked={rollup?.override === s}
              onSelect={() => onSet(s)}
            />
          ))}
        </Menu>
      )}
      {rollup?.override ? (
        <p className="text-xs text-muted-foreground">{statusCaption(rollup)}</p>
      ) : (
        hint && <p className="text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}
