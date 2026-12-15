import type { ReactNode } from "react";
import { Button } from "~/components/ui/Button";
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
      <EmptyState
        art="search"
        title="No responses match"
        className={className}
        actions={
          onClear && (
            <Button variant="secondary" size="sm" onClick={onClear}>
              Clear filters
            </Button>
          )
        }
      >
        Nothing fits the current filters.
      </EmptyState>
    );
  }
  return (
    <EmptyState art="answer-card" title="No responses yet" className={className}>
      {children ?? "Answers show up here as people submit the form."}
    </EmptyState>
  );
}
