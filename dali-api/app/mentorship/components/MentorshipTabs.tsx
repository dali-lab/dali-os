import { FileText, Heart } from "lucide-react";
import { PageTabRow, type PageRowControl } from "~/components/os-page";
import { MENTORSHIP_WARNINGS_NAV_ITEM } from "~/lib/nav-areas";
import { LISTS } from "~/lib/page-trails";

export const MENTORSHIP_TAB_LABELS = { mentees: "My mentees", notes: "Notes", warnings: "Warnings" };

export type MentorshipTab = keyof typeof MENTORSHIP_TAB_LABELS;

export function MentorshipTabs({
  open,
  canOpenWarnings,
  controls,
}: {
  open: MentorshipTab;
  canOpenWarnings: boolean;
  controls?: PageRowControl[];
}) {
  return (
    <PageTabRow
      label="Mentorship"
      tabs={[
        { label: MENTORSHIP_TAB_LABELS.mentees, icon: Heart, href: LISTS.mentorship.to, active: open === "mentees" },
        { label: MENTORSHIP_TAB_LABELS.notes, icon: FileText, href: LISTS.mentorshipNotes.to, active: open === "notes" },
        ...(canOpenWarnings
          ? [
              {
                label: MENTORSHIP_TAB_LABELS.warnings,
                icon: MENTORSHIP_WARNINGS_NAV_ITEM.icon,
                href: MENTORSHIP_WARNINGS_NAV_ITEM.href,
                active: open === "warnings",
              },
            ]
          : []),
      ]}
      controls={controls}
    />
  );
}
