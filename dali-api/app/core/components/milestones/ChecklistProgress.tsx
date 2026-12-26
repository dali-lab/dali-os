import { Tooltip } from "~/components/ui/floating/Tooltip";
import type { ProjectProgress } from "~/core/lib/milestones";
import { MilestoneStateIcon } from "~/projects/progress/timeline/MilestoneChip";

export function ChecklistProgress({ projects }: { projects: ProjectProgress[] }) {
  if (projects.length === 0) return null;
  const finished = projects.filter((p) => p.done === p.total);
  const open = projects.filter((p) => p.done < p.total);
  const allDone = open.length === 0;
  const list = (
    <div data-project-list className="flex flex-col gap-1.5 py-0.5">
      {[...finished, ...open].map((p) => {
        const done = p.done === p.total;
        return (
          <div key={p.id} data-project={p.id} data-done={done ? "1" : "0"} className="flex items-center gap-2">
            <MilestoneStateIcon state={done ? "done" : "open"} className="h-3.5 w-3.5" />
            <span className="min-w-0 flex-1 truncate text-sm text-foreground">{p.name}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {p.done}/{p.total}
            </span>
          </div>
        );
      })}
    </div>
  );
  return (
    <Tooltip variant="rich" content={list}>
      <button
        type="button"
        data-project-progress
        className="inline-flex h-6 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-os-hover hover:text-foreground"
      >
        <MilestoneStateIcon state={allDone ? "done" : "open"} className="h-3.5 w-3.5" />
        {finished.length} of {projects.length} {projects.length === 1 ? "project" : "projects"} done
      </button>
    </Tooltip>
  );
}
