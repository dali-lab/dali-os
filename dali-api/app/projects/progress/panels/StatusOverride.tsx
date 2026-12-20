import { ChevronDown } from "lucide-react";
import { Menu, MenuItem, MenuSeparator } from "~/components/ui/floating";
import { TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import type { ProgressRollup } from "../types";
import { overrideOptions, statusCaption } from "./model";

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
        <span className="text-sm text-foreground">{label}</span>
      ) : (
        <Menu
          ariaLabel="Status"
          trigger={
            <button
              type="button"
              aria-label={`Status: ${label}`}
              className="inline-flex h-8 items-center gap-2 self-start rounded-md border border-border bg-background px-2.5 text-sm text-foreground hover:bg-muted/40"
            >
              {label}
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            </button>
          }
        >
          <MenuItem checked={!rollup?.override} onSelect={() => onSet(null)}>
            From its tasks
          </MenuItem>
          <MenuSeparator />
          {overrideOptions().map((o) => (
            <MenuItem key={o.value} checked={rollup?.override === o.value} onSelect={() => onSet(o.value)}>
              {o.label}
            </MenuItem>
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
