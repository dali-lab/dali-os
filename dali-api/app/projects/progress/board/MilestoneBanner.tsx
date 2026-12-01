import { Flag } from "lucide-react";
import type { LabMilestone } from "../types";

export function MilestoneBanner({ milestone }: { milestone: LabMilestone }) {
  return (
    <div
      data-testid="milestone-banner"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-os-item border border-os-amber/30 bg-os-amber/10 px-3 py-2 text-sm"
    >
      <Flag aria-hidden className="h-4 w-4 shrink-0 text-os-amber" />
      <span className="font-medium text-foreground">{milestone.title}</span>
      {milestone.notes && <span className="text-muted-foreground">· {milestone.notes}</span>}
      <span className="text-muted-foreground">· Lab milestone · set by Core</span>
    </div>
  );
}
