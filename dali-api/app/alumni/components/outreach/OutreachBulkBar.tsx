import { useState } from "react";
import { MenuItem, MenuSeparator } from "~/components/ui/floating";
import { TASK_STATUSES } from "~/projects/lib/task-board";
import { boardPolicy } from "~/projects/lib/board-policy";
import { useProgress } from "~/projects/progress/context";
import { StatusMenuItem } from "~/projects/progress/StatusMenuItem";
import { BarButton, BarMenu, BulkBarShell } from "~/projects/progress/list/bulk-bar-parts";
import type { BulkRequest } from "~/projects/progress/list/bulk-client";
import { liveInitiatives, sortInitiatives } from "~/alumni/lib/outreach-model";
import { ComposeDialog } from "./ComposeDialog";
import { useOutreach } from "./outreach-context";

const POLICY = boardPolicy("AlumniOutreach");

export function OutreachBulkBar({
  count,
  busy,
  taskIds,
  onApply,
  onClear,
}: {
  count: number;
  busy: boolean;
  taskIds: string[];
  onApply: (req: BulkRequest) => void;
  onClear: () => void;
}) {
  const { options, tasks } = useProgress();
  const { initiatives } = useOutreach();
  const [composing, setComposing] = useState(false);
  const cards = taskIds.map((taskId) => ({ taskId, alumId: tasks.find((t) => t.id === taskId)?.outreach?.alumId ?? null }));

  return (
    <>
      <BulkBarShell count={count} busy={busy} ariaLabel="Edit selected alumni" testId="list-bulk-bar" onClear={onClear}>
        <BarMenu label="Status">
          {TASK_STATUSES.filter((s) => !POLICY.rejectedStatuses.includes(s)).map((s) => (
            <StatusMenuItem key={s} status={s} label={POLICY.statusLabels[s]} onSelect={() => onApply({ op: "status", value: s })} />
          ))}
        </BarMenu>
        <BarMenu label="Owner">
          {options.members.map((m) => (
            <MenuItem key={m.id} onSelect={() => onApply({ op: "owner", value: m.id })}>
              {m.name}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem onSelect={() => onApply({ op: "owner", value: null })}>Unassigned</MenuItem>
        </BarMenu>
        <BarMenu label="Initiative">
          {sortInitiatives(liveInitiatives(initiatives)).flatMap((i) =>
            i.roles.map((r) => (
              <MenuItem key={r.id} onSelect={() => onApply({ op: "story", value: r.id })}>
                {i.title} · {r.title}
              </MenuItem>
            )),
          )}
        </BarMenu>
        <BarButton onClick={() => setComposing(true)}>Send follow-up</BarButton>
      </BulkBarShell>
      {composing && <ComposeDialog cards={cards} onClose={() => setComposing(false)} onSent={onClear} />}
    </>
  );
}
