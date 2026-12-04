import { ClipboardCheck, FolderCog, GalleryHorizontal, Mail, Mails, Megaphone, Rocket, Shield } from "lucide-react";
import { ClusterHub } from "~/components/ClusterHub";
import {
  clusterTrail,
  findCluster,
  type NavCluster,
} from "~/lib/cluster-nav";

// Core is the lab-*process* area introduced by the nav-regroup flag: the work
// Core members do to run the lab, split out from Projects (staffing, intent to
// work, bids, level up) and from Admin (access, attendance, communications), so
// Admin can be strictly system-level and Projects can be what regular members
// actually use.
//
// Only the clustered tools live here; the flat process pages (staffing, intent
// to work, project bids, level up) are plain Core sub-tabs declared in
// app/lib/nav-areas.ts. Structure, trail, and card grid mirror Admin's
// (app/admin/adminNav.tsx) through the shared app/lib/cluster-nav.ts.

export type CoreClusterKey = "communications";

export const CORE_CLUSTERS: NavCluster[] = [
  {
    key: "communications",
    label: "Communications",
    description:
      "Reach the lab and campus: announcements, the campus listserv, in-app banners, and the copy behind every email.",
    icon: Megaphone,
    hubPath: "/core/communications",
    sections: [
      {
        key: "announcements",
        label: "Announcements",
        to: "/core/communications/announcements",
        icon: Megaphone,
        description:
          "Send an announcement to the lab, with an optional due date and attached form.",
      },
      {
        key: "listserv",
        label: "Listserv",
        to: "/core/communications/listserv",
        icon: Mails,
        description: "Submit emails for the campus listserv. The outreach lead reviews and sends them.",
      },
      {
        key: "banners",
        label: "Banners",
        to: "/core/communications/banners",
        icon: GalleryHorizontal,
        description: "Full-screen banners shown when members open DALI OS or visit a page.",
      },
      {
        key: "release-notes",
        label: "Release notes",
        to: "/core/communications/release-notes",
        icon: Rocket,
        description:
          "Write, review and publish what shipped, with an optional demo video and audience.",
        flag: "release-notes",
      },
      {
        key: "email",
        label: "Email templates",
        to: "/core/communications/email",
        icon: Mail,
        description:
          "The words in every email the app sends, from hiring decisions to course notices. Edited in place and shared by every cycle and course.",
      },
    ],
  },
];

/** The Core settings hub: doors to the setup pages, shown when `core-term-forms` is on. */
export const CORE_SETTINGS_CLUSTER: NavCluster = {
  key: "settings",
  label: "Core settings",
  description: "Who holds which role, where Core files things, and the words in every email.",
  icon: Shield,
  hubPath: null,
  sections: [
    { key: "access", label: "Roles & domains", to: "/core/access", icon: Shield, description: "Who holds which role in each domain." },
    { key: "drive-folders", label: "Drive folders", to: "/core/drive-folders", icon: FolderCog, description: "Where Core files meeting notes, agreements and templates." },
    { key: "email", label: "Email templates", to: "/core/communications/email", icon: Mail, description: "The words in every email the app sends." },
  ],
};

// Core's flat sub-tabs — every page that is reached straight from the sidebar
// rather than through a cluster hub, so its trail is just "Core > <page>".
// Roles & domains sits here rather than in an Access cluster: a cluster only
// bought an extra hop between the sidebar and the page.
const STANDALONE_LABELS: Record<string, string> = {
  attendance: "Attendance",
  staffing: "Staffing",
  "intent-to-work": "Intent to Work",
  "project-bids": "Project Bids",
  "level-up": "Level Up",
  access: "Roles & domains",
  agreements: "Agreements",
  "term-forms": "Term forms",
  settings: "Core settings",
  "drive-folders": "Drive folders",
  partners: "Partners",
  alumni: "Alumni",
  milestones: "Milestones",
  expenses: "Expense review",
};

export const CORE_ATTENDANCE_ICON = ClipboardCheck;

export function coreClusterByKey(key: string): NavCluster | undefined {
  return findCluster(CORE_CLUSTERS, key);
}

export function coreTrail(active: string, isAdmin: boolean) {
  const standalone = STANDALONE_LABELS[active];
  if (standalone) {
    return [
      { label: "Core", to: "/core" },
      { label: standalone },
    ];
  }
  return clusterTrail({
    rootLabel: "Core",
    rootPath: "/core",
    clusters: CORE_CLUSTERS,
    active,
    isAdmin,
  });
}

/**
 * A /core route's `handle`: `export const handle = coreHandle("roles")`. The
 * alias route modules under app/core/routes/ set this instead of re-exporting
 * the source page's admin handle, which is the whole reason those aliases are
 * files rather than shared route ids.
 *
 * `leafLabel`, when given, resolves an extra trailing crumb from the loader
 * data — e.g. `coreHandle("partners", (data) => data?.trailLabel)` so a
 * record page's trail reads "Core › Partner CRM › <record name>" instead of
 * stopping at the standalone label. Existing call sites that omit it are
 * unchanged.
 */
export function coreHandle(
  active: string,
  leafLabel?: (data: unknown) => string | null | undefined,
) {
  return {
    breadcrumbTrail: (data: unknown) => {
      const d = data as { isAdmin?: boolean; viewerIsAdmin?: boolean } | null;
      const trail = coreTrail(active, !!d?.isAdmin || !!d?.viewerIsAdmin);
      const label = leafLabel?.(data);
      return label ? [...trail, { label }] : trail;
    },
  };
}

export function CoreClusterHub({ clusterKey }: { clusterKey: CoreClusterKey }) {
  return <ClusterHub cluster={coreClusterByKey(clusterKey)} />;
}
