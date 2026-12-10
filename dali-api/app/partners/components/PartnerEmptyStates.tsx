import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function PartnerDirectoryEmpty({ filtered }: { filtered: boolean }) {
  return filtered ? (
    <EmptyState art="search" title="No partners match this search">
      Clearing a filter or searching by contact name widens the list.
    </EmptyState>
  ) : (
    <EmptyState art="buildings" title="No partners yet">
      Organizations, individual partners and their contacts show up here.
    </EmptyState>
  );
}

export function ReferralsEmpty({ filtered }: { filtered: boolean }) {
  return filtered ? (
    <EmptyState art="search" title="No referrals match this search" />
  ) : (
    <EmptyState art="referral" title="No referrals yet">
      Partners that members refer from Community show up here for review.
    </EmptyState>
  );
}
