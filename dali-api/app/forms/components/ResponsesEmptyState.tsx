import { NoResults } from "~/components/ui/empty-state/NoResults";
import type { ReactNode } from "react";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function ResponsesEmptyState({
  filtered = false,
  onClear,
  children,
  className,
}: {
  filtered?: boolean;
  onClear?: () => void;
  children?: ReactNode;
  className?: string;
}) {
  if (filtered) {
    return (
      <NoResults title="No responses match" className={className} onClear={onClear}>
        Nothing fits the current filters.
      </NoResults>
    );
  }
  return (
    <EmptyState art="answer-card" title="No responses yet" className={className}>
      {children ?? "Answers show up here as people submit the form."}
    </EmptyState>
  );
}
