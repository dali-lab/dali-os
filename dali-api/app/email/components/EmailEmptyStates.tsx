import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function InboxEmpty({ hasInbox }: { hasInbox: boolean }) {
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
