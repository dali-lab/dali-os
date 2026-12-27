import { Home, FileText, FolderKanban } from "lucide-react";
import type { PortalNavItem } from "~/lib/portal-nav";

export type OrgGroup = {
  orgId: string;
  orgName: string;
  projects: { id: string; name: string; iconEmoji: string | null }[];
};

// Home, Documents, then one row per project across every org the account belongs to.
// Across more than one org the label is disambiguated with the org name;
// within a single org the project name alone is unambiguous. No projects ⇒
// no rows beyond Home (pre-acceptance partners see just that).
export function buildPartnerNav(orgGroups: OrgGroup[]): PortalNavItem[] {
  const multiOrg = orgGroups.length > 1;
  const projectRows: PortalNavItem[] = orgGroups.flatMap((g) =>
    g.projects.map((p) => ({
      label: multiOrg ? `${g.orgName} · ${p.name}` : p.name,
      href: `/partner/projects/${p.id}`,
      icon: FolderKanban,
      emoji: p.iconEmoji,
    })),
  );
  return [
    { label: "Home", href: "/partner", icon: Home, matches: ["/partner/apply", "/partner/applications", "/partner/survey"] },
    { label: "Documents", href: "/partner/documents", icon: FileText },
    ...projectRows,
  ];
}
