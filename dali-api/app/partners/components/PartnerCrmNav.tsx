import { BarChart3, Building2, CalendarRange, Kanban, RefreshCcw, UserPlus } from "lucide-react";
import type { Crumb } from "~/components/Breadcrumbs";
import type { TabItem } from "~/components/ui/Tabs";

export const PARTNER_SETTINGS_PATH = "/core/partners/settings" as const;

const TABS = [
  { label: "Applications", href: "/core/partners", icon: Kanban },
  { label: "Renewals", href: "/core/partners/renewals", icon: RefreshCcw },
  { label: "Planning", href: "/core/partners/planning", icon: CalendarRange },
  { label: "Directory", href: "/core/partners/directory", icon: Building2 },
  { label: "Referrals", href: "/core/partners/referrals", icon: UserPlus },
  { label: "Reports", href: "/core/partners/reports", icon: BarChart3 },
] as const;

type PartnerTabHref = (typeof TABS)[number]["href"] | typeof PARTNER_SETTINGS_PATH;

const trailTo = (tab: PartnerTabHref): Crumb[] => [
  { label: "Core", to: "/core" },
  { label: "Partners", to: "/core/partners" },
  { label: TABS.find((t) => t.href === tab)?.label ?? "Settings", to: tab },
];

export function partnerTabHandle(tab: PartnerTabHref) {
  return { breadcrumbTrail: trailTo(tab) };
}

/** A partner record's trail: the tab that lists it, then its name. */
export function partnerRecordHandle(tab: PartnerTabHref, name: (data: unknown) => string | undefined) {
  return {
    breadcrumbTrail: (data: unknown) => {
      const label = name(data);
      return label ? [...trailTo(tab), { label }] : trailTo(tab);
    },
  };
}

// Applications is matched exactly; it is a prefix of every other tab's path.
export function partnerCrmTabs(pathname: string): TabItem[] {
  return TABS.map((tab) => ({
    label: tab.label,
    icon: tab.icon,
    href: tab.href,
    active: tab.href === "/core/partners" ? pathname === tab.href : pathname.startsWith(tab.href),
  }));
}
