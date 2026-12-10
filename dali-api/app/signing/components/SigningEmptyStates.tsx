import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function NoVersions() {
  return (
    <EmptyState art="page-seal" title="No versions yet">
      Select New version to author the agreement.
    </EmptyState>
  );
}

export function NotInForce() {
  return (
    <EmptyState art="page-seal" title="Not in force anywhere yet">
      Publish a version, then select Put in force.
    </EmptyState>
  );
}
