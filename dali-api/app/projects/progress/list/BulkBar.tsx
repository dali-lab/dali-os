import { boardPolicy } from "~/projects/lib/board-policy";
import { MenuItem, MenuSeparator, Popover } from "~/components/ui/floating";
import { BAR_TRIGGER, BarButton, BarMenu, BulkBarShell } from "./bulk-bar-parts";
import { TASK_STATUSES } from "~/projects/lib/task-board";
import { buildDeadlineContext, DeadlineMenu } from "../DeadlinePicker";
import { useProgress } from "../context";
import { StatusMenuItem } from "../StatusMenuItem";
import { flattenSprints, sprintCaption } from "../sprints";
import type { BulkRequest } from "./bulk-client";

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
  const policy = boardPolicy(boardKind);
  const sprints = flattenSprints(data.terms);
  const hasSprints = policy.sprints && data.anchor !== "None" && sprints.length > 0;
  const deadlineContext = buildDeadlineContext(data, null);

  return (
    <BulkBarShell count={count} busy={busy} ariaLabel="Edit selected tasks" testId="list-bulk-bar" onClear={onClear}>
      <BarMenu label="Status">
        {TASK_STATUSES.filter((s) => !policy.rejectedStatuses.includes(s)).map((s) => (
          <StatusMenuItem key={s} status={s} label={policy.statusLabels[s]} onSelect={() => onApply({ op: "status", value: s })} />
        ))}
      </BarMenu>
      {hasSprints && (
        <BarMenu label="Sprint">
          {sprints.map((s) => (
            <MenuItem key={s.startsOn} onSelect={() => onApply({ op: "sprint", value: new Date(s.startsOn).toISOString() })}>
              {sprintCaption(s, data.currentSprintStart, data.todayMs)}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem onSelect={() => onApply({ op: "sprint", value: null })}>No sprint</MenuItem>
        </BarMenu>
      )}
      <Popover
        ariaLabel="Deadline"
        trigger={<button type="button" className={BAR_TRIGGER}>Deadline</button>}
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
      {policy.parent && (
        <BarMenu label="Story">
          {options.stories.filter((s) => !s.archived).map((s) => (
            <MenuItem key={s.id} onSelect={() => onApply({ op: "story", value: s.id })}>
              {s.title}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem onSelect={() => onApply({ op: "story", value: null })}>No story</MenuItem>
        </BarMenu>
      )}
      {policy.allowToBacklog && <BarButton onClick={() => onApply({ op: "backlog" })}>To backlog</BarButton>}
    </BulkBarShell>
  );
}
