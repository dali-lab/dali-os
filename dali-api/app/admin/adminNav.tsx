import { PageTitle } from "~/components/PageTitle";
import {
  AppWindow,
  BarChart3,
  Bot,
  Clock,
  Compass,
  DoorOpen,
  Flag,
  Gamepad2,
  Inbox,
  LayoutDashboard,
  Mail,
  Scale,
  ScrollText,
  SendHorizonal,
  Server,
  ShieldBan,
  Sparkles,
  UserCog,
  UserPlus,
  Users,
} from "lucide-react";
import { useLocation, useRouteLoaderData } from "react-router";
import { useFeatureFlags } from "~/components/FeatureFlags";
import { PageTabRow, type PageRowControl } from "~/components/os-page";
import type { Crumb } from "~/components/Breadcrumbs";
import { clusterTrail, type NavCluster, type NavSection } from "~/lib/cluster-nav";

// Admin is one sidebar entry per tool family ("section"), each with its tools as
// in-page tabs. A section is a NavCluster and its tabs are NavSections, so the
// breadcrumb trail, the command palette and the sidebar all read this one list.

export type AdminAlertKey = "messaging" | "platform" | "infrastructure";

export type AdminSection = Omit<NavCluster, "hubPath"> & {
  /** The section's own URL. It redirects to the first tab the viewer can open. */
  path: string;
  hubPath: string;
  /** The page name two rail rows share, shown above them in the trail. */
  group?: string;
  alert?: AdminAlertKey;
};

const section = (s: Omit<AdminSection, "hubPath">): AdminSection => ({ ...s, hubPath: s.path });

export const ADMIN_OVERVIEW = {
  label: "Overview",
  path: "/admin",
  icon: LayoutDashboard,
  description: "What needs attention across DALI OS right now.",
};

export const ADMIN_SECTIONS: AdminSection[] = [
  section({
    key: "hire-setup",
    group: "Payroll",
    label: "Hire setup",
    path: "/admin/payroll/hire-setup",
    description: "The per-term payroll export: project, Core, Instructor and Technigala hires.",
    icon: UserPlus,
    adminOnly: true,
    sections: [
      { key: "hire-setup", label: "Hire setup", to: "/admin/payroll/hire-setup", icon: UserPlus, description: "The per-term payroll export: project, Core, Instructor and Technigala hires." },
    ],
  }),
  section({
    key: "reconcile",
    group: "Payroll",
    label: "Reconcile",
    path: "/admin/payroll/reconcile",
    description: "TimesheetX actuals against DALI OS staffing, by project and student.",
    icon: Scale,
    adminOnly: true,
    sections: [
      { key: "reconcile", label: "Reconcile", to: "/admin/payroll/reconcile", icon: Scale, description: "TimesheetX actuals against DALI OS staffing, by project and student." },
    ],
  }),
  section({
    key: "accounts",
    label: "Accounts",
    path: "/admin/accounts",
    description: "Who can sign in to DALI OS, from where, and the service accounts that act on their own.",
    icon: UserCog,
    sections: [
      { key: "users", label: "Site users", to: "/admin/accounts/users", icon: Users, adminOnly: true, description: "Every account on the site. Log in as anyone for support and testing." },
      { key: "security", label: "Security", to: "/admin/accounts/security", icon: ShieldBan, description: "Blocked addresses and trusted networks for sign-in." },
      { key: "service-accounts", label: "Service accounts", to: "/admin/accounts/service-accounts", icon: Bot, adminOnly: true, description: "Accounts that act on their own, like a kiosk or the website, with their keys and webhooks." },
    ],
  }),
  section({
    key: "messaging",
    label: "Messaging",
    path: "/admin/messaging",
    description: "The outbound email and Slack pipeline, and the accounts that send it.",
    icon: Mail,
    alert: "messaging",
    sections: [
      { key: "outbox", label: "Outbox", to: "/admin/messaging/outbox", icon: SendHorizonal, description: "Inspect, retry and cancel outbound email and Slack messages." },
      { key: "senders", label: "Senders & inboxes", to: "/admin/messaging/senders", icon: Inbox, description: "The Gmail account and daily cap behind each email purpose, and shared-inbox categories." },
    ],
  }),
  section({
    key: "insights",
    label: "Insights",
    path: "/admin/insights",
    description: "How the site is used, what AI costs, how the home screen games are played, and who changed what.",
    icon: BarChart3,
    sections: [
      { key: "analytics", label: "Analytics", to: "/admin/insights/analytics", icon: BarChart3, description: "Site usage, pageview trends and errors." },
      { key: "ai-usage", label: "AI usage", to: "/admin/insights/ai-usage", icon: Sparkles, description: "AI requests, tokens and estimated cost per member." },
      { key: "games", label: "Games", to: "/admin/insights/games", icon: Gamepad2, description: "How members play the home screen tunnel run." },
      { key: "audit-log", label: "Audit log", to: "/admin/insights/audit-log", icon: ScrollText, description: "Every admin action across the site." },
    ],
  }),
  section({
    key: "platform",
    label: "Platform",
    path: "/admin/platform",
    description: "Background jobs and feature rollouts.",
    icon: AppWindow,
    alert: "platform",
    sections: [
      { key: "jobs", label: "Jobs", to: "/admin/platform/jobs", icon: Clock, description: "Background job status and controls." },
      { key: "flags", label: "Feature flags", to: "/admin/platform/flags", icon: Flag, description: "Roll features out to everyone, roles, or named people." },
    ],
  }),
  section({
    key: "infrastructure",
    label: "Infrastructure",
    path: "/admin/infrastructure",
    description: "The Fly apps and Neon databases behind lab projects, and what needs a person.",
    icon: Server,
    alert: "infrastructure",
    sections: [
      { key: "infrastructure", label: "Infrastructure", to: "/admin/infrastructure", icon: Server, flag: "infra-dashboard", description: "The Fly apps and Neon databases behind lab projects, and what needs a person." },
    ],
  }),
  section({
    key: "rooms",
    label: "Rooms",
    path: "/admin/rooms",
    description: "Bookable DALI rooms and the iPad displays outside them.",
    icon: DoorOpen,
    sections: [
      { key: "rooms", label: "Rooms", to: "/admin/rooms", icon: DoorOpen, description: "Bookable DALI rooms and the iPad displays outside them." },
    ],
  }),
  section({
    key: "onboarding",
    label: "Onboarding",
    path: "/admin/onboarding",
    description: "Time-boxed onboarding activities for new members.",
    icon: Compass,
    sections: [
      { key: "onboarding", label: "Onboarding", to: "/admin/onboarding", icon: Compass, description: "Author and run onboarding activities like the scavenger hunt." },
    ],
  }),
];

export function sectionByKey(key: string): AdminSection | undefined {
  return ADMIN_SECTIONS.find((s) => s.key === key);
}

export function canSeeSection(section: AdminSection, isAdmin: boolean): boolean {
  return isAdmin || !section.adminOnly;
}

export function visibleTabs(
  section: AdminSection,
  isAdmin: boolean,
  flags: Partial<Record<string, boolean>> = {},
): NavSection[] {
  if (!canSeeSection(section, isAdmin)) return [];
  return section.sections.filter((t) => (isAdmin || !t.adminOnly) && (!t.flag || flags[t.flag]));
}

/** Where a section's own URL lands this viewer: the first tab they can open. */
export function sectionLanding(
  section: AdminSection,
  isAdmin: boolean,
  flags: Partial<Record<string, boolean>> = {},
): string | null {
  return visibleTabs(section, isAdmin, flags)[0]?.to ?? null;
}

export function adminTrail(active: string, isAdmin: boolean) {
  // A single-tab section stops the trail at the section, so it never reads
  // "Onboarding › Onboarding".
  const single = ADMIN_SECTIONS.find((s) => s.sections.length === 1 && s.sections[0]!.key === active);
  const trail = clusterTrail({
    rootLabel: "Admin",
    rootPath: "/admin",
    clusters: ADMIN_SECTIONS,
    active: single?.key ?? active,
    isAdmin,
  });
  if (!single?.group) return trail;
  const [root, section] = trail;
  const mates = ADMIN_SECTIONS.filter((s) => s.group === single.group);
  return [
    root!,
    { ...section!, label: single.group },
    {
      label: single.label,
      to: single.path,
      siblings: mates.map((s) => ({ label: s.label, to: s.path, current: s.key === single.key })),
    },
  ];
}

// A route's `handle` opts into the admin trail: `export const handle =
// adminHandle("jobs")`. Reads the viewer's admin status from the route's loader
// data (`isAdmin`, or `viewerIsAdmin` on the pages that name it that way).
export function adminHandle(active: string, leaf?: (params: URLSearchParams) => Crumb) {
  return {
    breadcrumbTrail: (data: unknown, params = new URLSearchParams()) => {
      const d = data as { isAdmin?: boolean; viewerIsAdmin?: boolean } | null;
      return [...adminTrail(active, !!d?.isAdmin || !!d?.viewerIsAdmin), ...(leaf ? [leaf(params)] : [])];
    },
  };
}

/** The viewer's admin status from the app shell, for client-side tab gating. */
export function useViewerIsAdmin(): boolean {
  return !!useRouteLoaderData<{ isAdmin?: boolean }>("routes/layout")?.isAdmin;
}

/**
 * The top of an Admin page. A section is a place, so its name is only in the
 * trail: what shows is the tabs and the main action. A page about one thing in
 * a section (an activity, an account) uses `RecordHeader` instead.
 */
export function AdminSectionHeader({ section: sectionKey, controls = [] }: { section: string; controls?: PageRowControl[] }) {
  const { pathname } = useLocation();
  const isAdmin = useViewerIsAdmin();
  const flags = useFeatureFlags();
  const section = sectionByKey(sectionKey);
  if (!section) return null;
  const tabs = visibleTabs(section, isAdmin, flags);
  return (
    <>
      <PageTitle hidden>{section.label}</PageTitle>
      {(tabs.length > 1 || controls.length > 0) && (
        <PageTabRow
          label={`${section.label} tools`}
          prefetch="intent"
          controls={controls}
          tabs={
            tabs.length > 1
              ? tabs.map((t) => ({
                  label: t.label,
                  icon: t.icon,
                  href: t.to,
                  active: pathname === t.to || pathname.startsWith(`${t.to}/`),
                }))
              : []
          }
        />
      )}
    </>
  );
}
