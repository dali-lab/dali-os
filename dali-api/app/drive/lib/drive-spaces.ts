// Single source of truth for the Drive's top-level space list. Mirrors
// `nav-areas.ts` in the same way `nav-areas.ts` mirrors the sidebar: one
// declared space per document-owning nav area, each with a backing strategy
// that Wave 1 will use to drive `loadDriveScopes`. Client-safe module — no
// Prisma, no *.server imports — so its unit test needs no client (same rule
// as `feature-flags.ts`).

import {
  FolderKanban,
  GraduationCap,
  HardDrive,
  Heart,
  Shield,
  Star,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { RoleFlags } from "~/lib/nav-areas";
import type { DriveItem } from "~/drive/lib/drive.server";

// ── Backing strategies ────────────────────────────────────────────────────────

/**
 * How the loader (Wave 1) will materialise items for this space:
 *
 * - `member`           — viewer's private drive (`workspaceType=Member`, `workspaceId=user`).
 * - `lab-open`         — lab-wide pages/files, top-level, no scoped-root carve-outs.
 * - `workspace-multi`  — one sub-space per workspace the viewer can access
 *                        (Projects / Education offerings).
 * - `process-root`      — the contents of a real root folder (`rootKey`), found
 *                        by process type and id. Visible to whoever can view
 *                        the root; the loader decides, not a role gate.
 * - `core-workspace`    — the Core workspace (`workspaceType=Core`): its root
 *                        folder's contents, Hiring included, for Core and Admin.
 * - `virtual-filter`   — a view over existing items, no physical root.
 *                        Partners (deferred): pages where `partnerVisible=true`.
 * - `shared-with-me`   — pages the viewer holds a named share on, flat, that
 *                        workspace membership does not already show them.
 * - `favorites`        — the items the viewer has favorited, from every space,
 *                        with a favorited folder's contents under it.
 */
export type DriveSpaceBacking =
  | "member"
  | "lab-open"
  | "workspace-multi"
  | "process-root"
  | "core-workspace"
  | "virtual-filter"
  | "shared-with-me"
  | "favorites";

export type DriveRootKey = "core" | "mentorship";

// ── Space definition ──────────────────────────────────────────────────────────

/**
 * A declared Drive space. One per document-owning nav area.
 *
 * `gate` mirrors the same `RoleFlags` predicates `nav-areas.ts` uses so the
 * Drive space selector stays in sync with the sidebar by construction.
 */
export type DriveSpaceDef = {
  /** Stable identifier, used as the `id` of the resulting `DriveTreeScope`. */
  key: string;
  label: string;
  icon: LucideIcon;
  backing: DriveSpaceBacking;
  /**
   * Optional visibility gate. Absent means always visible to any signed-in
   * member — mirrors the `gate?` on `NavArea`.
   */
  gate?: (r: RoleFlags) => boolean;
  /**
   * For `virtual-filter` spaces: the group slug/query naming the scoping group
   * (e.g. `"core"`). Documents which group's scoped folders the space filters to.
   */
  groupQuery?: string;
  /** For `process-root` spaces: which root folder backs the space. */
  rootKey?: DriveRootKey;
};

/** The id of the "All projects" space: every project the viewer is not on. */
export const ALL_PROJECTS_SPACE_KEY = "projects-all";

// ── Registry ──────────────────────────────────────────────────────────────────

/**
 * Ordered list of Drive spaces. The order here is the display order in the
 * space selector. Gates use the same `RoleFlags` predicates as `nav-areas.ts`.
 *
 * Partners: virtual-filter, deferred to Wave 4.
 */
export const DRIVE_SPACES: DriveSpaceDef[] = [
  {
    key: "mine",
    label: "My Drive",
    icon: HardDrive,
    backing: "member",
    // Always visible — every signed-in member has a private drive.
  },
  {
    key: "favorites",
    label: "Favorites",
    icon: Star,
    backing: "favorites",
  },
  {
    key: "shared",
    label: "Shared with me",
    icon: UserPlus,
    backing: "shared-with-me",
    // Always visible, even when empty: the empty state explains what lands here.
  },
  {
    key: "lab",
    label: "General",
    icon: Users,
    backing: "lab-open",
    // Always visible — the lab-wide space is open to all members.
  },
  {
    key: "projects",
    label: "Projects",
    icon: FolderKanban,
    backing: "workspace-multi",
    // Visible to anyone who can be staffed on a project (all members for now;
    // Wave 1 will filter to the viewer's actual project workspaces).
  },
  {
    key: ALL_PROJECTS_SPACE_KEY,
    label: "All projects",
    icon: FolderKanban,
    backing: "workspace-multi",
  },
  {
    key: "education",
    label: "Education",
    icon: GraduationCap,
    backing: "workspace-multi",
    // Visible to enrolled students, instructors, and Core (Wave 1 filters per
    // offering). No gate here: the sub-spaces are filtered at load time.
  },
  {
    key: "core",
    label: "Core",
    icon: Shield,
    backing: "core-workspace",
    rootKey: "core",
  },
  {
    key: "mentorship",
    label: "Mentorship",
    icon: Heart,
    backing: "process-root",
    rootKey: "mentorship",
  },
];

// ── Public helpers ─────────────────────────────────────────────────────────────

/**
 * The spaces visible to one viewer: every space whose `gate` passes for the
 * given `RoleFlags`. Mirrors `visibleAreas()` in `nav-areas.ts`.
 */
export function visibleDriveSpaces(r: RoleFlags): DriveSpaceDef[] {
  return DRIVE_SPACES.filter((s) => !s.gate || s.gate(r));
}

/** Whether a Drive scope id names a space whose top level is a root folder (Core, Mentorship). */
export function isProcessRootSpace(scopeId: string): boolean {
  return DRIVE_SPACES.some((s) => s.key === scopeId && (s.backing === "process-root" || s.backing === "core-workspace"));
}

/** Whether a Drive scope id is the Core workspace. */
export function isCoreSpace(scopeId: string): boolean {
  return scopeId === "core";
}

/** The id of the "Shared with me" space (its registry key doubles as the scope id). */
export const SHARED_SPACE_KEY = "shared";

/** Projects and All projects: the drives that list one folder per project. */
export function isProjectsSpace(scopeId: string): boolean {
  return scopeId === "projects" || scopeId === ALL_PROJECTS_SPACE_KEY;
}

/** The id of the "Favorites" space. */
export const FAVORITES_SPACE_KEY = "favorites";

/** A listing over items that live in other spaces: nothing is created in, moved to or deleted from it. */
export function isVirtualSpace(scopeId: string): boolean {
  return scopeId === SHARED_SPACE_KEY || scopeId === FAVORITES_SPACE_KEY;
}

/** The "Shared with me" space: the pages and files shared with the viewer by name. */
export function sharedSpaceItems(items: DriveItem[]): DriveItem[] {
  return items.filter((it) => (it.type === "doc" || it.type === "file") && it.sharedWithMe === true);
}

export const DRIVE_SPACE_AREA: Record<string, string> = {
  lab: "projects",
  projects: "projects",
  "projects-all": "projects",
  mentorship: "projects",
  education: "education",
  core: "core",
};
