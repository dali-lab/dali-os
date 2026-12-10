import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function NoAttendanceEventsState() {
  return (
    <EmptyState art="day-check" title="No attendance events yet">
      Project meetings, Core meetings and check-in events that track attendance show up here.
    </EmptyState>
  );
}

export function NoAttendanceMatchState() {
  return <EmptyState art="search" title="No events match this search" />;
}
