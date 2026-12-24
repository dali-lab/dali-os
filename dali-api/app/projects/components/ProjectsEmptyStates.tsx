import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function ProjectsEmpty({
  searching,
  filtered,
  onClearFilters,
}: {
  searching: boolean;
  filtered: boolean;
  onClearFilters: () => void;
}) {
  if (searching || filtered) {
    return (
      <EmptyState
        art="search"
        title={searching ? "No projects match this search" : "No projects match these filters"}
        actions={
          !searching && (
            <button type="button" onClick={onClearFilters} className="font-medium text-os-accent-ink hover:underline">
              Clear the filters
            </button>
          )
        }
      />
    );
  }
  return (
    <EmptyState art="card-grid" title="No projects yet">
      Projects will show up here once they are created.
    </EmptyState>
  );
}
