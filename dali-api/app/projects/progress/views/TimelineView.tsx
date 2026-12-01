import { useProgress } from "../context";
import type { TimelineViewProps } from "./props";

export function TimelineView(_props: TimelineViewProps) {
  const { timeline } = useProgress();
  return (
    <div data-view="timeline" className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
      Timeline: {timeline?.epics.length ?? 0} epics
    </div>
  );
}
