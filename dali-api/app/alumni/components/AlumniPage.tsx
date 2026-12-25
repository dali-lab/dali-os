import { useTabHref } from "~/hooks/useTabHref";
import { PageTitle } from "~/components/PageTitle";
import { ClipboardList, Users } from "lucide-react";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";
import { useSearchParamChoice } from "~/hooks/useSearchParamState";
import type { OutreachBoardExtras } from "~/alumni/lib/outreach-model";
import type { RosterRow } from "~/alumni/lib/roster-rows";
import { OutreachProvider } from "./outreach/outreach-context";
import { OutreachTab, type OutreachBoardProps } from "./outreach/OutreachTab";
import { RosterTab } from "./RosterTab";

export const ALUMNI_TABS = ["roster", "outreach"] as const;
export type AlumniTab = (typeof ALUMNI_TABS)[number];
export const DEFAULT_ALUMNI_TAB: AlumniTab = "outreach";

export type AlumniOutreachData = {
  board: OutreachBoardProps | null;
  extras: OutreachBoardExtras;
  currentUserId: string;
  owners: { id: string; name: string; photoUrl?: string | null }[];
};

export function AlumniPage({ rows, outreach }: { rows: RosterRow[]; outreach: AlumniOutreachData }) {
  const { tabHref } = useTabHref();
  const [tab] = useSearchParamChoice<AlumniTab>("tab", ALUMNI_TABS, DEFAULT_ALUMNI_TAB);
  return (
    <OutreachProvider rows={rows} extras={outreach.extras} currentUserId={outreach.currentUserId} owners={outreach.owners}>
      <PageRowControlsScope>
        <div className="flex flex-col gap-5">
          <PageTitle hidden>Alumni</PageTitle>
          <PageTabRow
            label="Alumni"
            tabs={[
              { label: "Roster", icon: Users, count: rows.length, active: tab === "roster", href: tabHref("roster") },
              { label: "Outreach", icon: ClipboardList, active: tab === "outreach", href: tabHref(null) },
            ]}
          />
          {tab === "roster" ? <RosterTab rows={rows} /> : <OutreachTab board={outreach.board} />}
        </div>
      </PageRowControlsScope>
    </OutreachProvider>
  );
}
