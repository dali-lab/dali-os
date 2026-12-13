import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function NoJourneysState() {
  return (
    <EmptyState art="path-flag" title="No journeys yet">
      Onboarding journeys show up here once they are published.
    </EmptyState>
  );
}

export function NoReviewsWaitingState() {
  return (
    <EmptyState art="graded-sheet" title="Nothing waiting for review">
      Submissions on journeys you can edit show up here.
    </EmptyState>
  );
}
