import { ROOMS_PATH } from "~/rooms/lib/paths";
import {
  ArrowUpCircle,
  Award,
  BadgeCheck,
  Bell,
  BookOpen,
  Library,
  Calendar,
  Briefcase,
  ClipboardCheck,
  ClipboardList,
  ClipboardPen,
  Clock,
  DoorOpen,
  Files,
  FileSignature,
  FileText,
  FolderCog,
  FolderKanban,
  Gamepad2,
  Gavel,
  Globe,
  GraduationCap,
  Handshake,
  HardDrive,
  Heart,
  HelpCircle,
  Home,
  Kanban,
  LayoutGrid,
  Images,
  Map as MapIcon,
  Lightbulb,
  ListTodo,
  Flag,
  Mail,
  MapPinned,
  Newspaper,
  Presentation,
  Receipt,
  RotateCw,
  Megaphone,
  Settings,
  Shield,
  Sparkles,
  UserPlus,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import {
  ADMIN_OVERVIEW,
  ADMIN_SECTIONS,
  type AdminAlertKey,
} from "~/admin/adminNav";
import { CORE_CLUSTERS } from "~/core/coreNav";
import { clusterEntryPath } from "~/lib/cluster-nav";
import type { FeatureFlagMap } from "~/lib/feature-flags";

// Single source of truth for the sidebar's "active area" dropdown and its
// vertical sub-tab children. Consolidates what used to be per-area *Pills.tsx
// factories and the inline pill arrays. The pinned trio (Home, My tasks,
// Calendar) is rendered separately in Layout and is intentionally NOT an area
// here. Admin's children derive from ADMIN_SECTIONS so its structure has one
// owner (app/admin/adminNav.tsx), not two.

// The role flags the layout already resolves and hands to <Layout>. Gates are
// expressed against these so the sidebar can filter areas + sub-tabs without
// any extra queries.
export type RoleFlags = {
  isCore: boolean;
  isAdmin: boolean;
  isDomainLead: boolean;
  isInterviewer: boolean;
  canViewForms: boolean;
  canViewStaffing: boolean;
  hasHiringAccess: boolean;
  // Hiring visibility under nav-regroup: Core/Admin/DomainLead always, plus a
  // regular member who reviews or interviews on a cycle that is live RIGHT NOW.
  // hasHiringAccess deliberately admits any-cycle reviewers forever; this does
  // not, so the tab disappears once a member's cycle closes.
  hasActiveHiringAccess: boolean;
  isLabMentor: boolean;
  isInstructor: boolean;
  hasAlumniView: boolean;
  owesCeCredit?: boolean;
  /** In the incoming hire cohort (their first term). Optional: only the shell resolves it. */
  isNewMember?: boolean;
};

export type SubTab = {
  label: string;
  href: string;
  icon: LucideIcon;
  // Omitted => always visible to anyone who can see the area.
  gate?: (r: RoleFlags) => boolean;
  // Shows the matching count from useAdminAttention() beside the label.
  alert?: AdminAlertKey;
  // Pages under another section's path that this tab claims for its viewer.
  owns?: string;
  // Pages with no rail row of their own that light this tab up.
  claims?: string[];
};

export type NavArea = {
  key: string;
  label: string;
  icon: LucideIcon;
  hubPath: string;
  description?: string;
  // Whether the area appears in the dropdown at all. Omitted => always.
  gate?: (r: RoleFlags) => boolean;
  subtabs: SubTab[];
};

// Admin's sections as sub-tabs, derived (not duplicated) from ADMIN_SECTIONS.
// Payroll is Admin-only; every other section is Core-visible.
const OFFERINGS_NAV_ITEM: SubTab = {
  label: "Offerings",
  href: "/education/offerings",
  icon: BookOpen,
  claims: ["/education/certificate-templates", "/education/manage/new"],
};

const CE_CREDIT_NAV_ITEM: SubTab = {
  label: "CE credit",
  href: "/education/ce-credit",
  icon: BadgeCheck,
  gate: (r) => r.owesCeCredit === true,
};

const adminSubtabs: SubTab[] = [
  {
    label: ADMIN_OVERVIEW.label,
    href: ADMIN_OVERVIEW.path,
    icon: ADMIN_OVERVIEW.icon,
  },
  ...ADMIN_SECTIONS.map((s) => ({
    label: s.label,
    href: s.path,
    icon: s.icon,
    alert: s.alert,
    gate: s.adminOnly ? (r: RoleFlags) => r.isAdmin : undefined,
  })),
];

// Order mirrors the former flat sidebar (navEntries) minus Calendar, which is
// now a pinned item. Sub-tabs + gates mirror the retired pill factories.
export const NAV_AREAS: NavArea[] = [
  {
    key: "projects",
    label: "Projects",
    icon: FolderKanban,
    hubPath: "/projects",
    subtabs: [
      { label: "Hub", href: "/projects", icon: LayoutGrid },
      {
        label: "Staffing",
        href: "/core/staffing",
        icon: Kanban,
        gate: (r) => r.canViewStaffing,
      },
      {
        label: "Intent to work",
        href: "/core/intent-to-work",
        icon: ClipboardPen,
        gate: (r) => r.canViewStaffing,
      },
      {
        label: "Project bids",
        href: "/core/project-bids",
        icon: Gavel,
        gate: (r) => r.canViewStaffing,
      },
      {
        label: "Level up",
        href: "/core/level-up",
        icon: ArrowUpCircle,
        gate: (r) => r.canViewStaffing,
      },
    ],
  },
  {
    key: "members",
    label: "People",
    icon: UsersRound,
    hubPath: "/members",
    subtabs: [
      { label: "Hub", href: "/members", icon: LayoutGrid },
      {
        label: "Groups",
        href: "/members/groups",
        icon: UsersRound,
        gate: (r) => !r.hasAlumniView,
      },
    ],
  },
  {
    key: "mentorship",
    label: "Mentorship",
    icon: Heart,
    hubPath: "/mentorship",
    gate: (r) => r.isLabMentor || r.isCore,
    subtabs: [
      { label: "Hub", href: "/mentorship", icon: Heart },
      { label: "Mentorship notes", href: "/mentorship/browse", icon: FileText },
    ],
  },
  {
    key: "drive",
    label: "Drive",
    icon: HardDrive,
    hubPath: "/drive",
    subtabs: [{ label: "Hub", href: "/drive", icon: LayoutGrid }],
  },
  {
    key: "education",
    label: "Education",
    icon: GraduationCap,
    hubPath: "/education",
    subtabs: [
      { label: "Hub", href: "/education", icon: LayoutGrid },
      OFFERINGS_NAV_ITEM,
      CE_CREDIT_NAV_ITEM,
      {
        label: "CE compliance",
        href: "/education/compliance",
        icon: Award,
        gate: (r) => r.isCore,
      },
    ],
  },
  {
    key: "hiring",
    label: "Hiring",
    icon: Briefcase,
    hubPath: "/hiring",
    gate: (r) => r.hasHiringAccess,
    subtabs: [
      { label: "My work", href: "/hiring", icon: ClipboardList },
      { label: "Applications", href: "/hiring/applications", icon: Files },
      {
        label: "Domain",
        href: "/hiring/domain-lead",
        icon: Globe,
        gate: (r) => r.isDomainLead,
      },
      {
        label: "Cycles",
        href: "/hiring/lead",
        icon: RotateCw,
        gate: (r) => r.isCore,
      },
      {
        label: "Waitlists",
        href: "/hiring/waitlists",
        icon: Clock,
        gate: (r) => r.isCore,
      },
      {
        label: "Onboarding",
        href: "/hiring/onboarding",
        icon: UserPlus,
        gate: (r) => r.isCore,
      },
      // The Hiring drive space (rubrics, templates, forms) is Core-only, so the
      // Library (its embedded view) and its Drive-folders config are Core/Admin.
      {
        label: "Library",
        href: "/hiring/library",
        icon: BookOpen,
        gate: (r) => r.isCore || r.isAdmin,
      },
      {
        label: "Drive folders",
        href: "/hiring/drive-folders",
        icon: FolderCog,
        gate: (r) => r.isCore,
      },
    ],
  },
  {
    key: "admin",
    label: "Admin",
    icon: Settings,
    hubPath: "/admin",
    gate: (r) => r.isCore,
    subtabs: adminSubtabs,
  },
];

// ---------------------------------------------------------------------------
// The nav-regroup area set.
//
// Areas grouped by WHO a surface is for, not by what it is: regular members
// get Lab + Community + Education (+ Hiring while they're on a live cycle),
// Core gets everything. Drive is not an area here at all — it is pinned under
// Calendar (see pinnedNavItems). Every Core process page keeps a
// working pre-regroup URL; the /core/* path is canonical only for flag-on
// viewers.
// ---------------------------------------------------------------------------

// Core's clustered tools as sub-tabs, derived (not duplicated) from
// CORE_CLUSTERS, exactly as Admin derives its own from ADMIN_SECTIONS.
const coreClusterSubtabs: SubTab[] = CORE_CLUSTERS.map((c) => ({
  label: c.label,
  href: clusterEntryPath(c),
  icon: c.icon,
}));

// Onboarding journeys. A first-term member gets it pinned under Drive, where
// they'll see it every day; everyone else finds it in the Education area.
const ONBOARDING_NAV_ITEM: SubTab = {
  label: "Journeys",
  href: "/journeys",
  icon: MapIcon,
};
const REFER_HREF = "/refer";
const CORE_TASKBOARD_NAV_ITEM: SubTab = {
  label: "Taskboard",
  href: "/core",
  icon: ListTodo,
};
export const CORE_TERM_FORMS_HREF = "/core/term-forms";
export const CORE_AGREEMENTS_HREF = "/core/agreements";
const CORE_TERM_FORMS_NAV_ITEM: SubTab = {
  label: "Term forms",
  href: CORE_TERM_FORMS_HREF,
  icon: ClipboardPen,
};
const CORE_AGREEMENTS_NAV_ITEM: SubTab = {
  label: "Agreements",
  href: CORE_AGREEMENTS_HREF,
  icon: FileSignature,
};
const CORE_SETTINGS_NAV_ITEM: SubTab = {
  label: "Core settings",
  href: "/core/settings",
  icon: Settings,
  claims: ["/core/access", "/core/drive-folders", "/core/slack"],
};
const CORE_ALUMNI_NAV_ITEM: SubTab = {
  label: "Alumni",
  href: "/core/alumni",
  icon: GraduationCap,
};
const CORE_MILESTONES_NAV_ITEM: SubTab = {
  label: "Milestones",
  href: "/core/milestones",
  icon: Flag,
};
export const CORE_EXPENSE_REVIEW_HREF = "/core/expenses";
const CORE_EXPENSE_REVIEW_NAV_ITEM: SubTab = {
  label: "Expense review",
  href: CORE_EXPENSE_REVIEW_HREF,
  icon: Receipt,
};
const PAPERWORK_NAV_ITEM: SubTab = {
  label: "Paperwork",
  href: "/paperwork",
  icon: FileText,
  gate: (r) => !r.hasAlumniView,
  claims: ["/expenses", REFER_HREF],
};

const ALUMNI_GAME_NAV_ITEM: SubTab = {
  label: "Pixel lab",
  href: "/alumni/lab",
  icon: Gamepad2,
  owns: "/alumni",
};

const REGROUPED_AREAS: NavArea[] = [
  {
    key: "projects",
    label: "Lab",
    icon: Users,
    hubPath: "/projects",
    description: "Projects, people, mentorship",
    subtabs: [
      { label: "Projects", href: "/projects", icon: FolderKanban },
      { label: "People", href: "/members", icon: UsersRound },
      {
        label: "Groups",
        href: "/members/groups",
        icon: Users,
        gate: (r) => !r.hasAlumniView,
      },
      { label: "Map", href: "/community", icon: MapPinned },
      {
        label: "Mentorship",
        href: "/mentorship",
        icon: Heart,
        gate: (r) => !r.hasAlumniView && (r.isLabMentor || r.isCore),
      },
      // Lab-wide Attendance: every meeting/event you're invited to, with each
      // event's roster (invited-scoped, see app/routes/attendance.tsx).
      {
        label: "Attendance",
        href: "/attendance",
        icon: ClipboardCheck,
        gate: (r) => !r.hasAlumniView,
      },
      PAPERWORK_NAV_ITEM,
    ],
  },
  {
    key: "community",
    label: "Community",
    icon: Sparkles,
    hubPath: "/community",
    description: "Alumni map, gallery, events",
    subtabs: [
      { label: "Map", href: "/community", icon: MapPinned },
      {
        label: "Opportunities",
        href: "/community/opportunities",
        icon: Lightbulb,
      },
      { label: "Gallery", href: "/community/gallery", icon: Images },
      { label: "Stories", href: "/stories", icon: Newspaper },
      { ...ALUMNI_GAME_NAV_ITEM, gate: (r) => !r.hasAlumniView },
    ],
  },
  {
    key: "education",
    label: "Education",
    icon: GraduationCap,
    hubPath: "/education",
    description: "Courses and sessions",
    subtabs: [
      {
        label: "Taskboard",
        href: "/education/taskboard",
        icon: CORE_TASKBOARD_NAV_ITEM.icon,
        gate: (r) => r.isCore || r.isInstructor,
      },
      { label: "Hub", href: "/education", icon: LayoutGrid },
      OFFERINGS_NAV_ITEM,
      ONBOARDING_NAV_ITEM,
      {
        label: "Teaching",
        href: "/education/teaching",
        icon: Presentation,
        gate: (r) => r.isCore || r.isInstructor,
      },
      CE_CREDIT_NAV_ITEM,
      {
        label: "CE compliance",
        href: "/education/compliance",
        icon: Award,
        gate: (r) => r.isCore,
      },
    ],
  },
  {
    key: "core",
    label: "Core",
    icon: Shield,
    hubPath: "/core",
    description: "Staffing, payroll, processes",
    gate: (r) => r.isCore,
    subtabs: [
      CORE_TASKBOARD_NAV_ITEM,
      CORE_MILESTONES_NAV_ITEM,
      { label: "Staffing", href: "/core/staffing", icon: Kanban },
      { label: "Partners", href: "/core/partners", icon: Handshake },
      CORE_EXPENSE_REVIEW_NAV_ITEM,
      CORE_ALUMNI_NAV_ITEM,
      {
        label: "Intent to work",
        href: "/core/intent-to-work",
        icon: ClipboardPen,
      },
      { label: "Project bids", href: "/core/project-bids", icon: Gavel },
      { label: "Level up", href: "/core/level-up", icon: ArrowUpCircle },
      { label: "Roles & domains", href: "/core/access", icon: Shield },
      ...coreClusterSubtabs,
      // Agreements left Admin's Documents cluster; it is lab process, not
      // system administration. It renders its own Core compliance console.
      CORE_AGREEMENTS_NAV_ITEM,
      { label: "Drive folders", href: "/core/drive-folders", icon: FolderCog },
    ],
  },
  {
    key: "hiring",
    label: "Hiring",
    icon: Briefcase,
    hubPath: "/hiring",
    description: "Applications and reviews",
    // Regular members see Hiring only while they are on a LIVE cycle, unlike
    // the flag-off gate which admits any-cycle reviewers forever.
    gate: (r) => r.hasActiveHiringAccess,
    subtabs: [
      { label: "My work", href: "/hiring", icon: ClipboardList },
      { label: "Applications", href: "/hiring/applications", icon: Files },
      {
        label: "Domain",
        href: "/hiring/domain-lead",
        icon: Globe,
        gate: (r) => r.isDomainLead,
      },
      {
        label: "Cycles",
        href: "/hiring/lead",
        icon: RotateCw,
        gate: (r) => r.isCore,
      },
      {
        label: "Waitlists",
        href: "/hiring/waitlists",
        icon: Clock,
        gate: (r) => r.isCore,
      },
      {
        label: "Onboarding",
        href: "/hiring/onboarding",
        icon: UserPlus,
        gate: (r) => r.isCore,
      },
      // The Hiring drive space (rubrics, templates, forms) is Core-only, so the
      // Library (its embedded view) and its Drive-folders config are Core/Admin.
      {
        label: "Library",
        href: "/hiring/library",
        icon: BookOpen,
        gate: (r) => r.isCore || r.isAdmin,
      },
      {
        label: "Drive folders",
        href: "/hiring/drive-folders",
        icon: FolderCog,
        gate: (r) => r.isCore,
      },
    ],
  },
  {
    key: "admin",
    label: "Admin",
    icon: Settings,
    hubPath: "/admin",
    description: "Members, roles, settings",
    gate: (r) => r.isCore,
    // Same system-level clusters as the flag-off nav — Admin's structure no
    // longer depends on the (retired) nav-regroup flag.
    subtabs: adminSubtabs,
  },
];

// One accent per area. It is the single section color: the tile ("mode logo")
// is a wash of it with the glyph in it, and `--area` on the shell root tints
// the rail's active row, icons and the section switcher from the same value.
// Plain hex (no var()/gradients): the tile derives its wash as `${tint}2e`,
// and every tint must read as ink on the dark nav.
// `ink` is the same accent restated for light pages — each tint is nav ink and
// far too pale on white, so the pair is hand-picked, not derived.
export type AreaTone = { tint: string; ink: string };

export const AREA_TONES: Record<string, AreaTone> = {
  projects: { tint: "#8FB6F2", ink: "#2F5FB5" },
  community: { tint: "#80D5CD", ink: "#0f6e7d" },
  education: { tint: "#FFD461", ink: "#855D00" },
  hiring: { tint: "#C9B2F5", ink: "#6B4AC2" },
  // Pink, not coral: coral's ink is the same red as Delete and Rejected.
  core: { tint: "#E68FBE", ink: "#A03078" },
  // Steel blue, not flat gray: the gray pastel vanished against the muted
  // surfaces its washes sit on (week bands, wells), while this keeps admin
  // reading neutral next to the brighter area tones.
  admin: { tint: "#9FB8D1", ink: "#46637F" },
};

export const DEFAULT_AREA_TINT = "#bababa";

export function areaTint(key: string | undefined): string {
  return (key && AREA_TONES[key]?.tint) || DEFAULT_AREA_TINT;
}

export function areaInk(key: string | undefined): string {
  return (key && AREA_TONES[key]?.ink) || "#0f6e7d";
}

// How much of the section color the open tab takes in light. Education's yellow
// is too faint at the usual share.
const TAB_MIX: Record<string, string> = { education: "55%" };

/** What fills a main button in light, and its label. Dark always takes the tint. */
export function areaFill(key: string): { fill: string; label: string } {
  return key === "education"
    ? { fill: areaTint(key), label: `color-mix(in srgb, ${areaInk(key)} 55%, black)` }
    : { fill: areaInk(key), label: "#ffffff" };
}

/** Whose color a page wears: the section the sidebar shows, so the two never differ. Home keeps the default. */
export function accentAreaKey(path: string, sidebarArea: string | undefined): string | undefined {
  return path === "/" ? undefined : sidebarArea;
}

/** The CSS variables a shell sets for a page in this area. */
export function areaToneVars(key: string): Record<`--${string}`, string> {
  const tint = areaTint(key);
  const ink = areaInk(key);
  const { fill, label } = areaFill(key);
  return {
    "--mode-accent": tint,
    "--mode-accent-ink": ink,
    "--mode-fill": fill,
    "--mode-on-fill": label,
    "--mode-tab-mix": TAB_MIX[key] ?? "36%",
  };
}

export const RAIL_AREA_ORDER = [
  "projects",
  "community",
  "core",
  "education",
  "hiring",
  "admin",
];

export function areaIconFor(key: string): LucideIcon | undefined {
  return REGROUPED_AREAS.find((a) => a.key === key)?.icon;
}

/**
 * The area set for one viewer. REGROUPED_AREAS is the base nav; NAV_AREAS
 * survives only to keep favourites saved under the old nav resolvable (see
 * ALL_AREAS).
 */
export function areasFor(flags: Partial<FeatureFlagMap> = {}): NavArea[] {
  const hidden = new Set<string>();
  hidden.add("/community");
  if (!flags["onboarding-journeys"]) hidden.add(ONBOARDING_NAV_ITEM.href);
  if (!flags["infra-dashboard"]) hidden.add("/admin/infrastructure");
  return REGROUPED_AREAS.map((a) =>
    a.key === "community" && !flags["pixel-lab-members"]
      ? { ...a, subtabs: a.subtabs.filter((t) => t.href !== ALUMNI_GAME_NAV_ITEM.href) }
      : a.key === "projects" ||
    a.key === "core" ||
    a.key === "education" ||
    a.key === "admin"
      ? {
          ...a,
          subtabs: (a.key === "core" && flags["core-term-forms"]
            ? coreTermFormsSubtabs()
            : a.subtabs
          ).filter((t) => !hidden.has(t.href)),
        }
      : a,
  );
}

function coreTermFormsSubtabs(): SubTab[] {
  const communications = coreClusterSubtabs.filter((t) =>
    t.href.startsWith("/core/communications"),
  );
  return [
    CORE_TASKBOARD_NAV_ITEM,
    CORE_MILESTONES_NAV_ITEM,
    { label: "Staffing", href: "/core/staffing", icon: Kanban },
    { label: "Partners", href: "/core/partners", icon: Handshake },
    CORE_TERM_FORMS_NAV_ITEM,
    CORE_AGREEMENTS_NAV_ITEM,
    CORE_EXPENSE_REVIEW_NAV_ITEM,
    CORE_ALUMNI_NAV_ITEM,
    ...communications,
    CORE_SETTINGS_NAV_ITEM,
  ];
}

const RESOURCES_NAV_ITEM: SubTab = {
  label: "Resources",
  href: "/resources",
  icon: Library,
};

/** The nav items pinned above the area dropdown, after Home / My tasks / Calendar. */
export function pinnedNavItems(
  r: Pick<RoleFlags, "hasAlumniView" | "isNewMember"> = { hasAlumniView: false },
  flags: Partial<FeatureFlagMap> = {},
): SubTab[] {
  if (r.hasAlumniView) return [];
  const drive: SubTab = { label: "Drive", href: "/drive", icon: HardDrive };
  return r.isNewMember && flags["onboarding-journeys"]
    ? [drive, RESOURCES_NAV_ITEM, ONBOARDING_NAV_ITEM]
    : [drive, RESOURCES_NAV_ITEM];
}

/** Where the wordmark and the workspace's first tab land. */
export const HOME_NAV_ITEM: SubTab = { label: "Home", href: "/", icon: Home };

const ALUMNI_COMMUNITY_NAV_ITEM: SubTab = {
  label: "Map",
  href: "/community",
  icon: MapPinned,
  owns: "/members",
  claims: ["/coffee-chats"],
};

// Alumni get one area, so the sidebar shows no section switcher for them.
const ALUMNI_AREAS: NavArea[] = [
  {
    key: "projects",
    label: "Lab",
    icon: FolderKanban,
    hubPath: "/currently",
    subtabs: [
      {
        label: "Currently at DALI",
        href: "/currently",
        icon: Sparkles,
        claims: ["/projects", "/stories", "/community/gallery"],
      },
      ALUMNI_GAME_NAV_ITEM,
      ALUMNI_COMMUNITY_NAV_ITEM,
      {
        label: "Opportunities",
        href: "/community/opportunities",
        icon: Lightbulb,
        claims: [REFER_HREF],
      },
    ],
  },
];

function ownedLen(pathname: string, t: SubTab): number {
  let best = t.owns && pathname.startsWith(t.owns + "/") ? t.owns.length : -1;
  for (const c of t.claims ?? []) {
    if (pathname === c || pathname.startsWith(c + "/"))
      best = Math.max(best, c.length);
  }
  return best;
}

/** The sub-tab that claims a path from another section (an alumnus's Community owns /members/:id). */
export function owningSubtab(
  path: string,
  flags: Partial<FeatureFlagMap> = {},
  r?: Pick<RoleFlags, "hasAlumniView" | "isNewMember">,
): SubTab | undefined {
  const p = pathnameOf(path);
  return areasForViewer(r, flags)
    .flatMap((a) => a.subtabs)
    .find((t) => t.owns && (p === t.owns || ownedLen(p, t) >= 0));
}

export function claimingSubtab(
  path: string,
  flags: Partial<FeatureFlagMap> = {},
  r?: Pick<RoleFlags, "hasAlumniView" | "isNewMember">,
): SubTab | undefined {
  const p = pathnameOf(path);
  return areasForViewer(r, flags)
    .flatMap((a) => a.subtabs)
    .find((t) => t.claims?.some((c) => p === c || p.startsWith(c + "/")));
}

export function areasForViewer(
  r: Pick<RoleFlags, "hasAlumniView" | "isNewMember"> | undefined,
  flags: Partial<FeatureFlagMap>,
): NavArea[] {
  // Pinned for them instead (pinnedNavItems), so no area may claim the path.
  if (r?.isNewMember) {
    return areasFor(flags).map((a) => ({
      ...a,
      subtabs: a.subtabs.filter((t) => t.href !== ONBOARDING_NAV_ITEM.href),
    }));
  }
  if (!r?.hasAlumniView) return areasFor(flags);
  return ALUMNI_AREAS;
}

/** Rooms, a tab of Calendar with its own row in the command palette. */
export const ROOMS_NAV_ITEM: SubTab = {
  label: "Rooms",
  href: ROOMS_PATH,
  icon: DoorOpen,
};

// Both area sets at once. isAreaSubtabPath and the icon map are read from places
// with no flag context — the topbar favorites star, the
// favorites/recents glyphs (FavoriteIcon), and parseRouteHref server-side. Both
// the legacy (NAV_AREAS) and current (areasFor) regrouped sets are included so a
// favorite saved under the old nav still resolves its area and icon.
const ALL_AREAS: NavArea[] = [
  ...NAV_AREAS,
  ...areasFor({ "onboarding-journeys": true }),
];

// These matchers are handed a live URL, not a bare pathname: the sidebar
// keeps the query string, and favorites are stored as `pathname + search`
// (the topbar star). An area and its sub-tab are a function of the path
// alone, so trim the query/hash before matching — otherwise
// /projects/staffing?term=25F matches no sub-tab and drops the sidebar back to
// the bare area.
function pathnameOf(path: string): string {
  const cut = path.search(/[?#]/);
  return cut === -1 ? path : path.slice(0, cut);
}

// A sub-tab can deep-link into a shared hub with a filter query — Core ▸
// Agreements points at /drive?type=agreement, and Core ▸ Communications' email
// templates at /drive?type=emailTemplate. Those pages live in the Drive but are
// owned by Core, so the bare /drive hub would otherwise win areaForPath by
// prefix and bounce the sidebar to Drive. A sub-tab whose href carries a query
// claims the exact filtered url instead: the path must match and every query
// param on the href must be present (extra params on the url are fine). Returns
// the full href length (query included) so the match ranks ABOVE the hub prefix;
// -1 when it doesn't apply or doesn't match.
function queryHrefMatchLen(url: string, href: string): number {
  const qi = href.indexOf("?");
  if (qi === -1) return -1;
  if (pathnameOf(url) !== href.slice(0, qi)) return -1;
  const want = new URLSearchParams(href.slice(qi + 1));
  const hashless = url.split("#")[0];
  const ui = hashless.indexOf("?");
  const have = new URLSearchParams(ui === -1 ? "" : hashless.slice(ui + 1));
  for (const [k, v] of want) if (have.get(k) !== v) return -1;
  return href.length;
}

// The area that owns a path. Two rules, in order:
//  1. an exact sub-tab href — the regrouped Projects area owns /members
//     and /mentorship, which are not under its hubPath at all, so prefix
//     matching alone would hand them to no area (or the wrong one);
//  2. otherwise the area whose hubPath is the path or a path-segment prefix.
// Longest match wins in both passes. Sub-tab subtrees (e.g. /members/:id) fall
// through to rule 2 via the borrowed area's own hubPath when it still exists,
// so ownedPrefixes covers those explicitly.
export function areaForPath(
  path: string,
  flags: Partial<FeatureFlagMap> = {},
  r?: Pick<RoleFlags, "hasAlumniView" | "isNewMember">,
): NavArea | undefined {
  const p = pathnameOf(path);
  const areas = areasForViewer(r, flags);

  let best: NavArea | undefined;
  let bestLen = -1;
  for (const a of areas) {
    for (const t of a.subtabs) {
      const matches = p === t.href || p.startsWith(t.href + "/");
      if (matches && t.href.length > bestLen) {
        best = a;
        bestLen = t.href.length;
      }
      if (ownedLen(p, t) > bestLen) {
        best = a;
        bestLen = ownedLen(p, t);
      }
      // A query-scoped deep-link (e.g. /drive?type=agreement) is owned by this
      // sub-tab's area, not the hub its path belongs to.
      const qLen = queryHrefMatchLen(path, t.href);
      if (qLen > bestLen) {
        best = a;
        bestLen = qLen;
      }
    }
    const hubMatches = p === a.hubPath || p.startsWith(a.hubPath + "/");
    if (hubMatches && a.hubPath.length > bestLen) {
      best = a;
      bestLen = a.hubPath.length;
    }
  }
  return best;
}

/** The pages Drive items open on, which keep the Drive pin and glyph. */
const DRIVE_ITEM_PATHS = ["/documents", "/slides", "/whiteboard", "/forms/edit"];

const SHELL_PAGE_ICONS: [string, LucideIcon][] = [
  ["/notifications", Bell],
  ["/calendar", Calendar],
  ["/email", Mail],
  ["/drive", HardDrive],
  ...DRIVE_ITEM_PATHS.map((path): [string, LucideIcon] => [path, HardDrive]),
  ["/resources", Library],
  ["/settings", Settings],
  ["/help", HelpCircle],
  ["/docs", BookOpen],
];

/** The glyph for a page outside every area (Home, My tasks, Calendar, ...), matching its sidebar row. */
export function shellPageIcon(
  path: string,
  homeHref: string,
): LucideIcon | undefined {
  const p = pathnameOf(path);
  if (p === homeHref) return Home;
  return SHELL_PAGE_ICONS.find(
    ([href]) => p === href || p.startsWith(href + "/"),
  )?.[1];
}

// The sub-tab to highlight for a path within its area. The Hub tab (href ===
// hubPath) only matches an exact path so deeper surfaces don't light it up;
// every other tab matches its own subtree. Longest matching href wins so
// nested surfaces prefer the more specific tab.
export function activeSubtabHref(
  area: NavArea,
  path: string,
): string | undefined {
  const p = pathnameOf(path);
  let best: string | undefined;
  let bestLen = -1;
  for (const t of area.subtabs) {
    const isHub = t.href === area.hubPath;
    const matches = isHub
      ? p === t.href
      : p === t.href || p.startsWith(t.href + "/");
    if (matches && t.href.length > bestLen) {
      best = t.href;
      bestLen = t.href.length;
    }
    if (ownedLen(p, t) > bestLen) {
      best = t.href;
      bestLen = ownedLen(p, t);
    }
    // Highlight a query-scoped deep-link (e.g. Core ▸ Agreements at
    // /drive?type=agreement) when the current url carries its filter, matching
    // areaForPath's ownership rule so the pill and the area agree.
    const qLen = queryHrefMatchLen(path, t.href);
    if (qLen > bestLen) {
      best = t.href;
      bestLen = qLen;
    }
  }
  return best;
}

// Is a pinned nav item (e.g. Drive, once regrouped) the owner of the current
// url? A pinned hub owns its pathname subtree — EXCEPT where a query-scoped area
// sub-tab claims the exact filtered url: Core ▸ Agreements lives at
// /drive?type=agreement but belongs to Core, so the Drive pin must NOT light up
// there. Handed a live url (pathname + search) like the other matchers, so the
// query is visible (`location.pathname` alone drops it).
export function isPinnedActive(
  path: string,
  href: string,
  flags: Partial<FeatureFlagMap> = {},
  r?: Pick<RoleFlags, "hasAlumniView" | "isNewMember">,
): boolean {
  const p = pathnameOf(path);
  const owned = href === "/drive" ? [href, ...DRIVE_ITEM_PATHS] : [href];
  if (!owned.some((o) => p === o || p.startsWith(o + "/"))) return false;
  // areaForPath returns an area only when a (query-scoped) sub-tab claims this
  // url; on a plain Drive url it's undefined, so the pin stays lit.
  return !areaForPath(path, flags, r);
}

/**
 * Does this page render its own horizontal nav row? Only `areaSubnav` pages
 * (e.g. calendar) do — the dali.os shell owns every other area's sub-navigation
 * from the sidebar. Anything that stands down "because the page has its own
 * row" (the history arrows) asks this so it doesn't double the row.
 */
export function hasSubnavRow(
  matches: readonly { handle?: unknown }[],
): boolean {
  return matches.some((m) => {
    const h = m.handle as { areaSubnav?: boolean } | undefined;
    return Boolean(h?.areaSubnav);
  });
}

// True when the path is exactly a non-hub area sub-tab (e.g. /projects/staffing).
// Drives the breadcrumb favorite star: every sub-tab landing page is directly
// pinnable, using the same affordance as project/person/partner detail pages.
export function isAreaSubtabPath(path: string): boolean {
  const p = pathnameOf(path);
  return ALL_AREAS.some((a) =>
    a.subtabs.some((t) => t.href !== a.hubPath && t.href === p),
  );
}

// Flat href → icon lookup across every area hub and sub-tab. Lets the
// Favorites/Recent rows show a starred route's real area glyph instead of a
// generic compass. Built once at module load.
const HREF_ICONS: Record<string, LucideIcon> = (() => {
  const map: Record<string, LucideIcon> = {};
  for (const area of ALL_AREAS) {
    map[area.hubPath] = area.icon;
    for (const t of area.subtabs) map[t.href] = t.icon;
  }
  return map;
})();

/** The nav icon for a route href (hub or sub-tab), or null if it isn't one. */
export function iconForHref(href: string): LucideIcon | null {
  try {
    return HREF_ICONS[new URL(href, "http://local").pathname] ?? null;
  } catch {
    return null;
  }
}

export function visibleAreas(
  r: RoleFlags,
  flags: Partial<FeatureFlagMap> = {},
): NavArea[] {
  return areasForViewer(r, flags).filter((a) => !a.gate || a.gate(r));
}

export function visibleSubtabs(area: NavArea, r: RoleFlags): SubTab[] {
  return area.subtabs.filter((t) => !t.gate || t.gate(r));
}
