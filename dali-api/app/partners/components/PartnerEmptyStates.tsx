import { NoResults } from "~/components/ui/empty-state/NoResults";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function PartnerDirectoryEmpty({ filtered, onClear }: { filtered: boolean; onClear?: () => void }) {
  return filtered ? (
    <NoResults title="No partners match" onClear={onClear}>
      Search looks at contact names too.
    </NoResults>
  ) : (
    <EmptyState art="buildings" title="No partners yet">
      Organizations, individual partners and their contacts show up here.
    </EmptyState>
  );
}

export function ReferralsEmpty({ filtered, onClear }: { filtered: boolean; onClear?: () => void }) {
  return filtered ? (
    <NoResults title="No referrals match" onClear={onClear} />
  ) : (
    <EmptyState art="referral" title="No referrals yet">
      Partners that members refer from Community show up here for review.
    </EmptyState>
  );
}
