import { useEffect, useState } from "react";
import { checklistProgress, checklistState } from "~/core/lib/milestones";
import { CheckToggle, MilestoneStateIcon } from "../timeline/MilestoneChip";
import type { LabMilestone } from "../types";

export function MilestoneBanner({
  milestone,
  onToggleCheck,
}: {
  milestone: LabMilestone;
  /** Left out when the viewer can't tick items, which shows them read-only. */
  onToggleCheck?: (itemId: string, done: boolean) => Promise<void>;
}) {
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  useEffect(() => setTicks({}), [milestone]);
  const checklist = (milestone.checklist ?? []).map((c) => ({ ...c, done: ticks[c.id] ?? c.done }));
  const state = checklistState(checklist);

  function toggle(itemId: string, done: boolean) {
    setTicks((prev) => ({ ...prev, [itemId]: done }));
    onToggleCheck?.(itemId, done).catch(() => setTicks((prev) => ({ ...prev, [itemId]: !done })));
  }

  return (
    <div
      data-testid="milestone-banner"
      data-state={state}
      className="flex flex-col gap-1.5 rounded-os-item border border-os-accent-ink/50 bg-os-accent-ink/15 px-3 py-2.5 text-sm"
    >
      <div className="flex items-center gap-2">
        <MilestoneStateIcon state={state} className="h-4 w-4" />
        <span className="min-w-0 flex-1 font-medium text-foreground">{milestone.title}</span>
        {checklist.length > 0 && (
          <span data-milestone-progress className="shrink-0 text-xs text-muted-foreground">
            {checklistProgress(checklist)}
          </span>
        )}
      </div>
      {milestone.notes && <p className="pl-6 text-muted-foreground">{milestone.notes}</p>}
      {checklist.length > 0 && (
        <ul className="flex flex-col gap-1.5 pl-6 pt-0.5">
          {checklist.map((item) => (
            <li key={item.id}>
              <CheckToggle
                label={item.title}
                checked={item.done}
                onChange={onToggleCheck ? (done) => toggle(item.id, done) : undefined}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
