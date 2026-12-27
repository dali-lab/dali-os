import { NoResults } from "~/components/ui/empty-state/NoResults";
import { useState, type ReactNode } from "react";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { useProgress } from "~/projects/progress/context";
import { useBoardFilters } from "~/projects/progress/hooks";
import { noMatchTitle, type OutreachInitiative } from "~/alumni/lib/outreach-model";
import { InitiativeDialog } from "./InitiativeDialog";

function Panel({ children }: { children: ReactNode }) {
  return <div className="rounded-os-card border border-dashed border-border bg-card/40 py-6">{children}</div>;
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
            <Button onClick={() => setOpen(true)}>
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
  const { filters, clear } = useBoardFilters();
  return (
    <Panel>
      <NoResults title={noMatchTitle(filters.query.trim())} onClear={clear} />
    </Panel>
  );
}

export function EmptyInitiativeColumn({ initiative }: { initiative: OutreachInitiative }) {
  const { data, canEdit } = useProgress();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      {!initiative.roles.every((r) => r.archived) ? (
        <p data-empty-column className="px-1 text-sm text-muted-foreground">No alumni</p>
      ) : (
        <div data-no-roles className="flex items-center justify-between gap-2 px-1 text-sm text-muted-foreground">
          <span>No roles yet</span>
          {canEdit && (
            <Button variant="ghost" onClick={() => setOpen(true)}>
              Add role
            </Button>
          )}
        </div>
      )}
      {open && <InitiativeDialog initiative={initiative} owners={data.members} onClose={() => setOpen(false)} />}
    </div>
  );
}
