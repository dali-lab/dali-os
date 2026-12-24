import { NoResults } from "~/components/ui/empty-state/NoResults";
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
      <NoResults title="No projects match" onClear={onClearFilters}>
        {searching ? "Nothing fits the search." : "Nothing fits the filters."}
      </NoResults>
    );
  }
  return (
    <EmptyState art="card-grid" title="No projects yet">
      Projects will show up here once they are created.
    </EmptyState>
  );
}
