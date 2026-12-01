import type { ReactElement, ReactNode } from "react";
import { X } from "lucide-react";
import { Menu, MenuItem, MenuSeparator, Popover } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";
import { TASK_STATUSES, TASK_STATUS_LABELS } from "~/projects/lib/task-board";
import { buildDeadlineContext, DeadlineMenu } from "../DeadlinePicker";
import { useProgress } from "../context";
import { flattenSprints, sprintCaption } from "../sprints";
import type { BulkRequest } from "./bulk-client";

const TRIGGER = "inline-flex h-8 items-center rounded-md px-2.5 text-sm font-medium transition-colors hover:bg-background/15";

function BarButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className={TRIGGER} onClick={onClick}>
      {children}
    </button>
  );
}

function BarMenu({ label, children }: { label: string; children: ReactNode }) {
  const trigger: ReactElement = <button type="button" className={TRIGGER}>{label}</button>;
  return (
    <Menu trigger={trigger} ariaLabel={label}>
      {children}
    </Menu>
  );
}

export function BulkBar({
  count,
  busy,
  onApply,
  onClear,
}: {
  count: number;
  busy: boolean;
  onApply: (req: BulkRequest) => void;
  onClear: () => void;
}) {
  const { data, options, boardKind } = useProgress();
  const sprints = flattenSprints(data.terms);
  const hasSprints = data.anchor !== "None" && sprints.length > 0;
  const deadlineContext = buildDeadlineContext(data, null);

  return (
    <div
      role="toolbar"
      aria-label="Edit selected tasks"
      data-testid="list-bulk-bar"
      className={cn(
        "fixed bottom-6 left-1/2 z-30 flex max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center gap-1 rounded-full bg-foreground px-3 py-1.5 text-background shadow-[0_16px_40px_var(--color-os-shadow)]",
        busy && "pointer-events-none opacity-70",
      )}
    >
      <span className="whitespace-nowrap px-2 text-sm font-medium">{count} selected</span>
      <span className="text-background/50" aria-hidden>·</span>
      <BarMenu label="Status">
        {TASK_STATUSES.map((s) => (
          <MenuItem key={s} onSelect={() => onApply({ op: "status", value: s })}>
            {TASK_STATUS_LABELS[s]}
          </MenuItem>
        ))}
      </BarMenu>
      {hasSprints && (
        <BarMenu label="Sprint">
          {sprints.map((s) => (
            <MenuItem key={s.startsOn} onSelect={() => onApply({ op: "sprint", value: new Date(s.startsOn).toISOString() })}>
              {sprintCaption(s, data.currentSprintStart)}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem onSelect={() => onApply({ op: "sprint", value: null })}>No sprint</MenuItem>
        </BarMenu>
      )}
      <Popover
        ariaLabel="Deadline"
        trigger={<button type="button" className={TRIGGER}>Deadline</button>}
      >
        {(close) => (
          <div className="flex flex-col gap-1">
            {data.anchor !== "None" && (
              <button
                type="button"
                className="rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
                onClick={() => {
                  onApply({ op: "deadline", value: { mode: "sprintEnd" } });
                  close();
                }}
              >
                End of their sprint
              </button>
            )}
            <DeadlineMenu
              value={null}
              context={deadlineContext}
              onPick={(next) => {
                onApply({ op: "deadline", value: { mode: "date", dueAt: next.dueAt } });
                close();
              }}
            />
            <button
              type="button"
              className="rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-muted"
              onClick={() => {
                onApply({ op: "deadline", value: { mode: "date", dueAt: null } });
                close();
              }}
            >
              Clear deadline
            </button>
          </div>
        )}
      </Popover>
      <BarMenu label="Owner">
        {options.members.map((m) => (
          <MenuItem key={m.id} onSelect={() => onApply({ op: "owner", value: m.id })}>
            {m.name}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem onSelect={() => onApply({ op: "owner", value: null })}>Unassigned</MenuItem>
      </BarMenu>
      {boardKind === "Standard" && (
        <BarMenu label="Story">
          {options.stories.map((s) => (
            <MenuItem key={s.id} onSelect={() => onApply({ op: "story", value: s.id })}>
              {s.title}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem onSelect={() => onApply({ op: "story", value: null })}>No story</MenuItem>
        </BarMenu>
      )}
      <BarButton onClick={() => onApply({ op: "backlog" })}>To backlog</BarButton>
      <IconButton label="Clear selection" icon={X} tooltipSide="top" onClick={onClear} className="text-background hover:bg-background/15" />
    </div>
  );
}
