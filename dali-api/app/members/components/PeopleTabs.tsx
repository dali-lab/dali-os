import { UserRound, UsersRound } from "lucide-react";
import { PageTabRow, type PageRowControl } from "~/components/os-page";
import { GROUPS_NAV_ITEM } from "~/lib/nav-areas";
import { LISTS } from "~/lib/page-trails";

export const PEOPLE_TAB_LABELS = { directory: "Directory", groups: "Groups" };

export type PeopleTab = keyof typeof PEOPLE_TAB_LABELS;

/** The People page's tabs. Without groups to open, the directory stands alone and has no row. */
export function PeopleTabs({
  open,
  canOpenGroups = true,
  controls = [],
}: {
  open: PeopleTab;
  canOpenGroups?: boolean;
  controls?: PageRowControl[];
}) {
  if (!canOpenGroups && controls.length === 0) return null;
  return (
    <PageTabRow
      label="People"
      tabs={
        canOpenGroups
          ? [
              { label: PEOPLE_TAB_LABELS.directory, icon: UserRound, href: LISTS.people.to, active: open === "directory" },
              { label: PEOPLE_TAB_LABELS.groups, icon: UsersRound, href: GROUPS_NAV_ITEM.href, active: open === "groups" },
            ]
          : []
      }
      controls={controls}
    />
  );
}
