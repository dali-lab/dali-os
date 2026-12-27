import { NoResults } from "~/components/ui/empty-state/NoResults";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function MentorshipGridEmpty({
  termSelected,
  hasMentors,
  query,
  onClear,
}: {
  termSelected: boolean;
  hasMentors: boolean;
  query: string;
  onClear?: () => void;
}) {
  if (!termSelected) {
    return (
      <EmptyState art="pairs" title="No term selected">
        Pick a term to see the weekly mentorship grid.
      </EmptyState>
    );
  }
  if (hasMentors) {
    return (
      <NoResults title="No pairs match" onClear={onClear}>
        {query.trim() && `No mentors or mentees match "${query.trim()}".`}
      </NoResults>
    );
  }
  return (
    <EmptyState art="pairs" title="No pairs this term">
      Mentors and mentees paired this term show up here.
    </EmptyState>
  );
}
