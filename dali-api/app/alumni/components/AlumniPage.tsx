import { ClipboardList, Users } from "lucide-react";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";
import { EmptyState } from "~/components/ui/EmptyState";
import { useSearchParamChoice } from "~/hooks/useSearchParamState";
import type { RosterRow } from "~/alumni/lib/roster-rows";
import { RosterTab } from "./RosterTab";

export const ALUMNI_TABS = ["roster", "outreach"] as const;
export type AlumniTab = (typeof ALUMNI_TABS)[number];
export const DEFAULT_ALUMNI_TAB: AlumniTab = "outreach";

export function AlumniPage({ rows }: { rows: RosterRow[] }) {
  const [tab, setTab] = useSearchParamChoice<AlumniTab>("tab", ALUMNI_TABS, DEFAULT_ALUMNI_TAB);
  return (
    <PageRowControlsScope>
      <div className="flex flex-col gap-5">
        <PageTabRow
          label="Alumni"
          tabs={[
            { label: "Roster", icon: Users, count: rows.length, active: tab === "roster", onClick: () => setTab("roster") },
            { label: "Outreach", icon: ClipboardList, active: tab === "outreach", onClick: () => setTab("outreach") },
          ]}
        />
        {tab === "roster" ? (
          <RosterTab rows={rows} />
        ) : (
          <EmptyState title="No outreach yet">Alumni added to roles on initiatives show up here.</EmptyState>
        )}
      </div>
    </PageRowControlsScope>
  );
}
