import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function MentorshipGridEmpty({
  termSelected,
  hasMentors,
  query,
}: {
  termSelected: boolean;
  hasMentors: boolean;
  query: string;
}) {
  if (!termSelected) {
    return (
      <EmptyState art="pairs" title="No term selected">
        Pick a term to see the weekly mentorship grid.
      </EmptyState>
    );
  }
  return (
    <EmptyState art={hasMentors ? "search" : "pairs"} title={hasMentors ? "No pairs match" : "No pairs this term"}>
      {hasMentors
        ? `No mentors or mentees match "${query.trim()}".`
        : "Mentors and mentees paired this term show up here."}
    </EmptyState>
  );
}
