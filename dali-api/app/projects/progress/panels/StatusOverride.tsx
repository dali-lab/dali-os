import { PANEL_FIELD, PanelFieldValue } from "~/components/PanelField";
import { Menu, MenuItem, MenuSeparator } from "~/components/ui/floating";
import { TASK_STATUSES, TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { cn } from "~/lib/cn";
import type { ProgressRollup } from "../types";
import { StatusPill } from "../PropertyChip";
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
    <div className="flex min-w-0 flex-1 flex-col">
      {disabled ? (
        <span className="flex h-8 items-center">
          <StatusPill status={effective} label={label} />
        </span>
      ) : (
        <Menu
          ariaLabel="Status"
          trigger={
            <button type="button" aria-label={`Status: ${label}`} className={cn(PANEL_FIELD, "self-start py-0.5")}>
              <PanelFieldValue add="Set status" arrow="always">
                <StatusPill status={effective} label={label} />
              </PanelFieldValue>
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
