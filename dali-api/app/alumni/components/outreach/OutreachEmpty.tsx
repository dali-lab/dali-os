import { useState, type ReactNode } from "react";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { useProgress } from "~/projects/progress/context";
import { useBoardFilters } from "~/projects/progress/hooks";
import { noMatchTitle, type OutreachInitiative } from "~/alumni/lib/outreach-model";
import { InitiativeDialog } from "./InitiativeDialog";

function Panel({ children }: { children: ReactNode }) {
  return <div className="rounded-os-card border border-dashed border-os-container bg-os-card/40 py-6">{children}</div>;
}

export function NoInitiatives() {
  const { data, canEdit } = useProgress();
  const [open, setOpen] = useState(false);
  return (
    <Panel>
      <EmptyState
        art="columns"
        title="No initiatives yet"
        actions={
          canEdit && (
            <Button size="sm" onClick={() => setOpen(true)}>
              New initiative
            </Button>
          )
        }
      >
        Initiatives hold the roles Core needs alumni for, such as a meetup or a mentor round.
      </EmptyState>
      {open && <InitiativeDialog initiative={null} owners={data.members} onClose={() => setOpen(false)} />}
    </Panel>
  );
}

export function NoMatches() {
  const { filters, setFilters } = useBoardFilters();
  const hasFilters = filters.owners.length > 0 || !!filters.initiative || filters.overdue;
  return (
    <Panel>
      <EmptyState
        art="search"
        title={noMatchTitle(filters.query)}
        actions={
          <>
            {filters.query && (
              <Button size="sm" variant="secondary" onClick={() => setFilters({ query: "" })}>
                Clear search
              </Button>
            )}
            {hasFilters && (
              <Button size="sm" variant="secondary" onClick={() => setFilters({ owners: [], initiative: null, overdue: false })}>
                Clear filters
              </Button>
            )}
          </>
        }
      />
    </Panel>
  );
}

export function EmptyColumnCard() {
  return (
    <div data-empty-column className="flex items-center gap-2 rounded-os-item border border-dashed border-os-container p-3 opacity-60" aria-hidden>
      <div className="h-5 w-5 shrink-0 rounded-full bg-os-container" />
      <div className="flex flex-1 flex-col gap-1.5">
        <div className="h-1.5 w-3/4 rounded-full bg-os-container" />
        <div className="h-1.5 w-1/2 rounded-full bg-os-container" />
      </div>
    </div>
  );
}

export function EmptyInitiativeColumn({ initiative }: { initiative: OutreachInitiative }) {
  const { data, canEdit } = useProgress();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <EmptyColumnCard />
      {initiative.roles.every((r) => r.archived) && (
        <div data-no-roles className="flex items-center justify-between gap-2 px-1 text-sm text-muted-foreground">
          <span>No roles yet</span>
          {canEdit && (
            <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
              Add role
            </Button>
          )}
        </div>
      )}
      {open && <InitiativeDialog initiative={initiative} owners={data.members} onClose={() => setOpen(false)} />}
    </div>
  );
}
