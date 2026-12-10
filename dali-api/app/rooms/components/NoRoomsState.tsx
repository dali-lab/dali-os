import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function NoRoomsState() {
  return (
    <EmptyState art="door" title="No rooms to book yet">
      Lab rooms open for booking show up here with their free times.
    </EmptyState>
  );
}
