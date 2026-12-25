import { partnerTabHandle } from "~/partners/components/PartnerCrmNav";
import { Table } from "~/components/ui/Table";
// Core triage view for the Partner Bounty referrals that members submit at
// /refer. Replaces the old slot-based generic-form submissions database — each
// row is a PartnerReferral, grouped visually by tier, with an at-a-glance
// "reached out?" marker so Partner Relations knows what's still untouched.

import { FilterBar, filterCountText } from "~/components/FilterBar";
import { Link, redirect, useLoaderData } from "react-router";
import { Check, Handshake, Rocket, Snowflake } from "lucide-react";
import type { Route } from "./+types/core.partners.referrals";
import { useFilteredList } from "~/hooks/useFilteredList";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import {
  REFERRAL_TIER_LABEL,
  REFERRAL_TIER_PAYOUT_USD,
} from "~/partners/lib/referral-quiz";
import {
  listReferralsForCore,
  type ReferralListRow,
} from "~/partners/lib/referrals.server";
import { REFERRAL_STATUS_LABEL } from "~/partners/lib/referral-status";
import { relativeTime } from "~/lib/relative-time";
import { cn } from "~/lib/cn";
import { ReferralsEmpty } from "~/partners/components/PartnerEmptyStates";

export const meta: Route.MetaFunction = () => [
  { title: "Referrals · DALI OS" },
];

export const handle = { ...partnerTabHandle("/core/partners/referrals"), areaSubnav: true };

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return redirect("/portal");
  if (!(await isCore(auth.user.sub))) return redirect("/");
  const referrals = await listReferralsForCore();
  return { referrals };
}

const TIER_ICON = {
  Cold: Snowflake,
  Warm: Handshake,
  FullPitch: Rocket,
} as const;

export default function PartnerReferralsList() {
  const { referrals } = useLoaderData<typeof loader>();
  const [search, setSearch] = useSearchParamState("q", { debounceMs: 300 });

  const { filtered } = useFilteredList(referrals, {
    search,
    searchFields: (r) => [
      r.partnerName,
      r.partnerEmail ?? "",
      r.partnerOrgName ?? "",
      r.referrerName,
    ],
  });

  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        search={{ value: search, onChange: setSearch, placeholder: "Search referrals" }}
        columns={[]}
        count={filterCountText(filtered.length, referrals.length, ["referral", "referrals"])}
      />

      {filtered.length === 0 ? (
        <ReferralsEmpty filtered={referrals.length > 0} onClear={() => setSearch("")} />
      ) : (
        <Table>
            <thead>
              <tr>
                <th>Tier</th>
                <th>Partner</th>
                <th>Referred by</th>
                <th>Received</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <ReferralRow key={r.id} row={r} />
              ))}
            </tbody>
          </Table>
      )}
    </div>
  );
}

function ReferralRow({ row }: { row: ReferralListRow }) {
  const Icon = TIER_ICON[row.tier];
  return (
    <tr>
      <td>
        <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
          <Icon className="size-icon-sm" />
          {REFERRAL_TIER_LABEL[row.tier]}
          <span className="text-muted-foreground">
            · ${REFERRAL_TIER_PAYOUT_USD[row.tier]}
          </span>
        </span>
      </td>
      <td>
        <Link
          to={`/core/partners/referrals/${row.id}`}
          className="font-medium text-foreground hover:underline"
        >
          {row.partnerName}
        </Link>
        {row.partnerOrgName && (
          <div className="text-xs text-muted-foreground">
            {row.partnerOrgName}
          </div>
        )}
        {row.partnerEmail && (
          <div className="text-xs text-muted-foreground">{row.partnerEmail}</div>
        )}
      </td>
      <td className="text-foreground">{row.referrerName}</td>
      <td className="text-muted-foreground">
        {relativeTime(row.createdAt)}
      </td>
      <td>
        <span
          className={cn(
            "inline-flex items-center gap-1 text-xs",
            row.status === "Sent" ? "text-os-amber" : "text-foreground",
          )}
        >
          {row.status !== "Sent" && <Check className="size-icon-sm" />}
          {REFERRAL_STATUS_LABEL[row.status]}
        </span>
      </td>
    </tr>
  );
}
