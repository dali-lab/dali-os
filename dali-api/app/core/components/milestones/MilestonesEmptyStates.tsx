import type { ReactNode } from "react";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function TermNotSetUp({ label }: { label: string | null }) {
  return (
    <EmptyState art="flags-line" title="Term not set up" className="py-12">
      {label} isn't set up yet. An admin needs to add the term first.
    </EmptyState>
  );
}

export function NoMilestones({ termLabel, actions }: { termLabel: string; actions: ReactNode }) {
  return (
    <EmptyState art="flags-line" title="No milestones yet" actions={actions}>
      Nothing planned for {termLabel} yet.
    </EmptyState>
  );
}

export function NothingForWeek({ week }: { week: number }) {
  return (
    <EmptyState art="flags-line" title={`Nothing for week ${week} yet`} className="py-4">
      Add a milestone or something to plan below.
    </EmptyState>
  );
}
