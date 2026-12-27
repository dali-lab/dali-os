import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function TimelineEmpty() {
  return (
    <EmptyState art="timeline-bars" title="No timeline for this board yet">
      Epics and their stories appear here once the team plans them.
    </EmptyState>
  );
}
