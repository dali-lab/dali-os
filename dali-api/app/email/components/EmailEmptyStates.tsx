import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { NoResults } from "~/components/ui/empty-state/NoResults";

export function InboxEmpty({ hasInbox, onClearSearch }: { hasInbox: boolean; onClearSearch?: () => void }) {
  if (hasInbox && onClearSearch) return <NoResults title="No mail matches your search" onClear={onClearSearch} />;
  return hasInbox ? (
    <EmptyState art="inbox-tray" title="Nothing here">
      There is no mail in this folder.
    </EmptyState>
  ) : (
    <EmptyState art="inbox-tray" title="No inbox connected">
      Connect an inbox to see mail here.
    </EmptyState>
  );
}
