import { Button } from "~/components/ui/Button";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function ProjectsEmpty({
  searching,
  filtered,
  onClearFilters,
  onNew,
}: {
  searching: boolean;
  filtered: boolean;
  onClearFilters: () => void;
  onNew?: () => void;
}) {
  if (searching || filtered) {
    return (
      <NoResults title="No projects match" onClear={onClearFilters}>
        {searching ? "Nothing fits the search." : "Nothing fits the filters."}
      </NoResults>
    );
  }
  return (
    <EmptyState
      art="card-grid"
      title="No projects yet"
      actions={onNew && <Button variant="primary" onClick={onNew}>New project</Button>}
    >
      Projects will show up here once they are created.
    </EmptyState>
  );
}
