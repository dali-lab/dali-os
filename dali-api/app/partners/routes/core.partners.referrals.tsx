import { partnerTabHandle } from "~/partners/components/PartnerCrmNav";
import { Pill } from "~/components/ui/Pill";
import { LINKED_ROW_CLASS, RowLink } from "~/components/ui/RowLink";
import { Table } from "~/components/ui/Table";
// Core triage view for the Partner Bounty referrals that members submit at
// /refer. Replaces the old slot-based generic-form submissions database — each
// row is a PartnerReferral, grouped visually by tier, with an at-a-glance
// "reached out?" marker so Partner Relations knows what's still untouched.

import { FilterBar, filterCountText, listFilter } from "~/components/FilterBar";
import { redirect, useLoaderData } from "react-router";
import { Handshake, ListChecks, Rocket, Snowflake } from "lucide-react";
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
import { REFERRAL_STATUS_LABEL, REFERRAL_STATUS_MEANING, type ReferralStatus } from "~/partners/lib/referral-status";
import { relativeTime } from "~/lib/relative-time";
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

  const [statusParam, setStatusParam] = useSearchParamState("status");
  const statuses = statusParam.split(",").filter((s): s is ReferralStatus => s in REFERRAL_STATUS_LABEL);
  const byStatus = statuses.length > 0 ? referrals.filter((r) => statuses.includes(r.status)) : referrals;

  const { filtered } = useFilteredList(byStatus, {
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
        columns={[
          listFilter({
            key: "status",
            label: "Status",
            icon: ListChecks,
            values: statuses,
            options: (Object.keys(REFERRAL_STATUS_LABEL) as ReferralStatus[]).map((value) => ({ value, label: REFERRAL_STATUS_LABEL[value] })),
            onChange: (next) => setStatusParam(next.join(",")),
          }),
        ]}
        count={filterCountText(filtered.length, referrals.length, ["referral", "referrals"])}
      />

      {filtered.length === 0 ? (
        <ReferralsEmpty filtered={referrals.length > 0} onClear={() => {
            setSearch("");
            setStatusParam("");
          }} />
      ) : (
        <Table>
          <thead>
              <tr>
                <th>Partner</th>
                <th>Tier</th>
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
    <tr className={LINKED_ROW_CLASS}>
      <td>
        <RowLink to={`/core/partners/referrals/${row.id}`}>{row.partnerName}</RowLink>
        {row.partnerOrgName && (
          <div className="text-xs text-muted-foreground">
            {row.partnerOrgName}
          </div>
        )}
        {row.partnerEmail && (
          <div className="text-xs text-muted-foreground">{row.partnerEmail}</div>
        )}
      </td>
      <td>
        <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
          <Icon className="size-icon-sm" />
          {REFERRAL_TIER_LABEL[row.tier]}, ${REFERRAL_TIER_PAYOUT_USD[row.tier]}
        </span>
      </td>
      <td className="text-foreground">{row.referrerName}</td>
      <td className="text-muted-foreground">
        {relativeTime(row.createdAt)}
      </td>
      <td>
        <Pill dot={REFERRAL_STATUS_MEANING[row.status]}>{REFERRAL_STATUS_LABEL[row.status]}</Pill>
      </td>
    </tr>
  );
}
