// Server-only helper: loads per-scope DriveItems for the Drive hub's Browse
// lens and applies the form-placement de-dup logic so this code never reaches
// the client bundle (*.server.ts convention enforced by client-bundle-leak test).

import { loadDriveScope, buildLinkedProcessMap } from "~/drive/lib/drive.server";
import type { DriveItem, ProjectPageRow, ProjectFileRow } from "~/drive/lib/drive.server";
import { isImpersonating, type AuthSuccess } from "~/lib/auth";
import { favoritePageIds, favoritePageWorkspaces } from "~/lib/user-pages.server";
import { withChildCounts } from "~/drive/lib/drive-counts.server";
import { loadSharedWithMe } from "~/drive/lib/drive-shared.server";
import { ALL_PROJECTS_SPACE_KEY, FAVORITES_SPACE_KEY, visibleDriveSpaces } from "~/drive/lib/drive-spaces";
import { getPageAccess } from "~/lib/pageAccess.server";
import { ensureAllRoots, findAllRoots, type RootKey } from "~/drive/lib/drive-roots.server";
import type { RoleFlags } from "~/lib/nav-areas";
import { offeringSpaceState, projectSpaceState } from "~/lib/space-access.server";
import { isProjectMember } from "~/lib/roles";
import { isOfferingManager } from "~/lib/offering-manager.server";
import { NO_CAN } from "~/drive/lib/item-can";
import { withOwnerNames } from "~/drive/lib/item-owners.server";

// Tag each doc/folder/form item with whether the viewer has favorited it (drives
// the inline star). Files/agreements aren't page-favoritable, so they pass
// through untagged. Mutates in place for brevity — the arrays are freshly built.
function tagFavorites(items: DriveItem[], favIds: Set<string>): DriveItem[] {
  return items.map((it) =>
    (it.type === "doc" || it.type === "folder" || it.type === "form") && favIds.has(it.id)
      ? { ...it, favorited: true }
      : it,
  );
}

export type DriveTreeScope = {
  id: string;
  label: string;
  iconEmoji: string | null;
  items: DriveItem[];
  /** DB parent that this scope's top level maps to. null for My Drive/Lab/
   *  projects (top level = parentPageId null); set to the root folder id for
   *  the process-root drives (Core, Mentorship), so creates/moves land
   *  inside the root. */
  rootFolderId?: string | null;
  /**
   * Signal ③: human-readable audience label for the space/folder scope chip
   * (e.g. "Core only", "Hiring team", "Everyone in the lab"). Derived from
   * `Page.scopeKind` + resolved group audience in Wave 2; unpopulated in Wave 0.
   */
  scopeAudience?: string | null;
  /** False on a drive-list entry whose contents have not been fetched yet. */
  loaded?: boolean;
};

// Given a flat item list and a root folder id, return the ids of the root plus
// every descendant (folder or leaf) reachable through parentFolderId.
function subtreeIds(items: DriveItem[], rootId: string): Set<string> {
  const childrenOf = new Map<string, string[]>();
  for (const it of items) {
    const p = it.parentFolderId;
    if (p === null) continue;
    const list = childrenOf.get(p);
    if (list) list.push(it.id);
    else childrenOf.set(p, [it.id]);
  }
  const out = new Set<string>([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const cur = queue.pop()!;
    for (const child of childrenOf.get(cur) ?? []) {
      if (!out.has(child)) {
        out.add(child);
        queue.push(child);
      }
    }
  }
  return out;
}

/** A carved-out space lists a subset of its workspace's items, so an item whose
 *  parent didn't make the cut has nowhere to render — the browser builds its
 *  tree from `parentFolderId`, and an item pointing at an absent parent is
 *  simply never drawn. That happens whenever a Core-scoped folder is moved
 *  inside an unscoped Lab folder: it's carved out of the Lab space and lands in
 *  Core with a parent Core doesn't hold, vanishing from the Drive entirely.
 *  Lifting those to the space's top level keeps them reachable. Pure. */
export function latestUpdate(items: Array<{ updatedAt: Date | string }>): Date {
  let latest = 0;
  for (const item of items) latest = Math.max(latest, new Date(item.updatedAt).getTime() || 0);
  return new Date(latest);
}

export function liftOrphans(items: DriveItem[]): DriveItem[] {
  const present = new Set(items.map((it) => it.id));
  return items.map((it) =>
    it.parentFolderId !== null && !present.has(it.parentFolderId)
      ? { ...it, parentFolderId: null }
      : it,
  );
}

/**
 * The Favorites space: every favorited item from the given pools, plus the
 * contents of each favorited folder so it can be browsed in place. A favorite
 * whose parent is not along stands at the top level. First pool wins an id.
 * `favIds` iterates in the user's favorites order (see favoritePageIds), which
 * favorited items follow.
 */
export function favoriteSpaceItems(pools: DriveItem[][], favIds: Set<string>): DriveItem[] {
  const seen = new Set<string>();
  const out: DriveItem[] = [];
  for (const pool of pools) {
    const inside = new Set<string>();
    for (const it of pool) {
      if (it.type === "folder" && favIds.has(it.id)) for (const id of subtreeIds(pool, it.id)) inside.add(id);
    }
    for (const it of pool) {
      if (seen.has(it.id) || !(favIds.has(it.id) || inside.has(it.id))) continue;
      seen.add(it.id);
      out.push(favIds.has(it.id) ? { ...it, favorited: true } : it);
    }
  }
  const rank = new Map([...favIds].map((id, i) => [id, i]));
  const rankOf = (it: DriveItem) => rank.get(it.id) ?? Number.POSITIVE_INFINITY;
  out.sort((a, b) => {
    const ra = rankOf(a);
    const rb = rankOf(b);
    return ra === rb ? 0 : ra < rb ? -1 : 1;
  });
  return liftOrphans(out);
}

const ROOT_AUDIENCE: Record<RootKey, string> = {
  core: "Core only",
  mentorship: "Mentors",
};

// Core members get any missing root created on first load, so the creator is
// always someone the root's scope admits. Everyone else only sees roots that
// already exist.
async function resolveLiveRoots(userSub: string, isCore: boolean) {
  const found = await findAllRoots();
  const missing = (["core", "mentorship"] as const).some((k) => !found.byKey[k]);
  if (!isCore || !missing) return found;
  try {
    await ensureAllRoots(userSub);
  } catch (err) {
    console.error("Drive roots could not be ensured", err);
    return found;
  }
  return findAllRoots();
}

type WorkspaceOut = {
  key: string;
  label: string;
  kind: "lab" | "project" | "education";
  projectIconEmoji?: string | null;
};

export type DriveScopeArgs = {
  /** The viewer's already-resolved session; its `user.sub` is the viewer. */
  auth: AuthSuccess;
  /** The viewer's own projects: the "Projects" drive. */
  projectWorkspaces: WorkspaceOut[];
  /** Every other project, behind the "All projects" drive. */
  otherProjectWorkspaces?: WorkspaceOut[];
  /** Education offerings the viewer can access (enrolled / instructor / Core). */
  educationWorkspaces: WorkspaceOut[];
  /** Whether to include agreement templates in the Lab scope (= isCore). */
  canManageAgreements: boolean;
  /** Whether the viewer is Core — gates the Core drive space. */
  isCore: boolean;
  request: Request;
  /** Name each item's owner (the Owner column of the spaces layout). */
  withOwners?: boolean;
};

/**
 * The Browse lens's DriveScopes. Registry-driven: iterates
 * `visibleDriveSpaces(roleFlags)` and dispatches on each space's backing
 * strategy. My Drive, General (Lab-wide), Projects and Education materialise
 * per their strategy; Core is its own workspace and Mentorship is a limited
 * root folder in Lab, each shown only to viewers who can view its root. Hiring
 * is an ordinary folder inside Core.
 *
 * `only` names the drives to fill (the rest are not loaded and not returned);
 * `listOnly` returns every drive with no contents, marked `loaded: false`.
 *
 * Forms are Pages (kind Form) and arrive inside each scope's page load, so a
 * form sits wherever its page does and follows page access: no cross-scope
 * de-dup is needed. A form whose folder was archived or deleted is lifted to
 * its scope's top level by the loader.
 */
async function loadScopes(
  {
    auth,
    projectWorkspaces,
    otherProjectWorkspaces = [],
    educationWorkspaces,
    canManageAgreements,
    isCore,
    request,
    withOwners = false,
  }: DriveScopeArgs,
  mode: { only: ReadonlySet<string> | null; listOnly?: boolean },
): Promise<DriveTreeScope[]> {
  const { only, listOnly = false } = mode;
  // Build the minimal RoleFlags needed by the drive-spaces gates. The registry
  // gates only read `isCore` (the Core space is Core-only); the other fields
  // default to false (safe: we'd only under-show, never over-show).
  const roleFlags: RoleFlags = {
    isCore,
    hasHiringAccess: false,
    isAdmin: false,
    isDomainLead: false,
    isInterviewer: false,
    canViewForms: false,
    canViewStaffing: false,
    hasActiveHiringAccess: false,
    isLabMentor: false,
    isInstructor: false,
    hasAlumniView: false,
  };
  const spaces = visibleDriveSpaces(roleFlags);
  const userSub = auth.user.sub;

  const mineProjectIds = projectWorkspaces.map((w) => w.key);
  const otherProjectIds = otherProjectWorkspaces.map((w) => w.key);
  const projectNames = new Map([...projectWorkspaces, ...otherProjectWorkspaces].map((w) => [w.key, w.label]));
  const projectEmojis = new Map(
    [...projectWorkspaces, ...otherProjectWorkspaces].map((w) => [w.key, w.projectIconEmoji ?? null]),
  );
  const educationIds = educationWorkspaces.map((w) => w.key);
  const educationNames = new Map(educationWorkspaces.map((w) => [w.key, w.label]));

  // My Drive is the member's private space (Member-workspace pages and files,
  // i.e. their personal notes). An admin impersonating them gets the scope but
  // none of its contents — nothing personal is even queried.
  const hidePersonal = isImpersonating(auth);

  const processSpaces = spaces.filter((s) => (s.backing === "process-root" || s.backing === "core-workspace") && s.rootKey);

  const wants = (key: string) => !listOnly && (only === null || only.has(key));
  const favoriteNeeds = !listOnly && only?.has(FAVORITES_SPACE_KEY) ? await favoritePageWorkspaces(userSub) : null;
  const needMember = wants("mine") || (favoriteNeeds?.member ?? false);
  const needShared = wants("shared") || wants(FAVORITES_SPACE_KEY);
  const needLab = wants("lab") || wants("mentorship") || (favoriteNeeds?.lab ?? false);
  const needCore = wants("core") || (favoriteNeeds?.core ?? false);
  const loadProjectIds = [
    ...(wants("projects") ? mineProjectIds : []),
    ...(wants(ALL_PROJECTS_SPACE_KEY) ? otherProjectIds : []),
    ...[...(favoriteNeeds?.projects ?? [])].filter((id) => projectNames.has(id)),
  ].filter((id, i, all) => all.indexOf(id) === i);
  const loadEducationIds = [
    ...(wants("education") ? educationIds : []),
    ...[...(favoriteNeeds?.offerings ?? [])].filter((id) => educationNames.has(id)),
  ].filter((id, i, all) => all.indexOf(id) === i);

  // Signal ②: build process linkages once for the whole load (no per-row queries).
  const linkedProcessMapPending = buildLinkedProcessMap();
  const liveRootsPending = resolveLiveRoots(userSub, isCore);
  // Whether the viewer can open each root only needs the roots, not the Lab load.
  const rootAccessPending = liveRootsPending.then((live) =>
    Promise.all(
      processSpaces.map(async (space) => {
        const key = space.rootKey!;
        const rootId = live.byKey[key];
        if (!rootId) return null;
        const access = await getPageAccess(userSub, rootId, request);
        return access.canView ? { key, rootId } : null;
      }),
    ),
  );
  const [
    favIds,
    memberItems,
    sharedItems,
    labItems,
    coreItems,
    liveRoots,
    rootAccess,
    ...scopeItemArrays
  ] = await Promise.all([
    favoritePageIds(userSub),
    hidePersonal || !needMember
      ? Promise.resolve<DriveItem[]>([])
      : loadDriveScope({ userSub, scope: { kind: "Member" }, request }),
    hidePersonal || !needShared
      ? Promise.resolve<DriveItem[]>([])
      : loadSharedWithMe({ userSub, request }),
    needLab
      ? linkedProcessMapPending.then((linkedProcessMap) =>
          loadDriveScope({
            userSub,
            scope: { kind: "Lab" },
            request,
            linkedProcessMap,
          }),
        )
      : Promise.resolve<DriveItem[]>([]),
    needCore
      ? linkedProcessMapPending.then((linkedProcessMap) =>
          loadDriveScope({ userSub, scope: { kind: "Core" }, request, linkedProcessMap }),
        )
      : Promise.resolve<DriveItem[]>([]),
    liveRootsPending,
    rootAccessPending,
    ...loadProjectIds.map((projectId) =>
      linkedProcessMapPending.then((linkedProcessMap) =>
        loadDriveScope({
          userSub,
          scope: { kind: "Project", projectId },
          request,
          linkedProcessMap,
        }),
      ),
    ),
    ...loadEducationIds.map((offeringId) =>
      linkedProcessMapPending.then((linkedProcessMap) =>
        loadDriveScope({
          userSub,
          scope: { kind: "EducationOffering", offeringId },
          request,
          linkedProcessMap,
        }),
      ),
    ),
  ]);
  const [projectEditableList, educationEditableList] = await Promise.all([
    Promise.all(
      loadProjectIds.map(async (pid) => {
        if (isCore) return true;
        const space = await projectSpaceState(userSub, pid, request);
        return !space.archived && !space.earlierOnly && Boolean(await isProjectMember(userSub, pid, request));
      }),
    ),
    Promise.all(
      loadEducationIds.map(async (oid) => {
        const space = await offeringSpaceState(userSub, oid, request);
        return (isCore || !space.archived) && Boolean(await isOfferingManager(userSub, oid));
      }),
    ),
  ]);
  const projectItems = new Map(loadProjectIds.map((pid, i) => [pid, scopeItemArrays[i]]));
  const projectEditable = new Map(loadProjectIds.map((pid, i) => [pid, projectEditableList[i]]));
  const educationItems = new Map(loadEducationIds.map((oid, i) => [oid, scopeItemArrays[loadProjectIds.length + i]]));
  const educationEditable = new Map(loadEducationIds.map((oid, i) => [oid, educationEditableList[i]]));

  // Carve every root's subtree out of its workspace load: a Mentorship root
  // must never show as a folder in General, and a viewer who cannot open a root
  // has no space for it either. The root itself is dropped and its children
  // re-rooted to the space's top level.
  const carved = new Set<string>();
  const rootSpaceItems = new Map<RootKey, DriveItem[]>();
  const visibleRootIds = new Map<RootKey, string>();
  for (const rootId of liveRoots.ids) {
    for (const id of subtreeIds(labItems, rootId)) carved.add(id);
  }
  for (const visible of rootAccess) {
    if (!visible) continue;
    const { key, rootId } = visible;
    visibleRootIds.set(key, rootId);
    const pool = key === "core" ? coreItems : labItems;
    const inRoot = subtreeIds(pool, rootId);
    rootSpaceItems.set(
      key,
      pool
        .filter((it) => inRoot.has(it.id) && it.id !== rootId)
        .map((it) => (it.parentFolderId === rootId ? { ...it, parentFolderId: null } : it)),
    );
  }

  for (const [key, items] of rootSpaceItems) rootSpaceItems.set(key, liftOrphans(items));
  const labVisibleBase = carved.size > 0 ? labItems.filter((it) => !carved.has(it.id)) : labItems;

  // Strip managed artifacts from the Lab scope (same as legacy).
  const labVisibleItems = labVisibleBase.filter(
    (it) => it.type !== "agreement" && it.type !== "rubric",
  );

  const filteredLab = labVisibleItems;

  // One synthetic top-level folder per workspace; each workspace's real items
  // are reparented so their root-level parentFolderId points at it, letting
  // the browser drill in. Items already nested under a real folder keep theirs.
  const groupItems = (
    ids: string[],
    pool: Map<string, DriveItem[]>,
    editable: Map<string, boolean>,
    folder: (id: string) => { title: string; iconEmoji: string | null; href: string },
  ): DriveItem[] => {
    const out: DriveItem[] = [];
    for (const id of ids) {
      const contents = pool.get(id) ?? [];
      out.push({
        type: "folder",
        id,
        ...folder(id),
        parentFolderId: null,
        system: true,
        can: { ...NO_CAN, edit: editable.get(id) ?? false },
        updatedAt: latestUpdate(contents),
        sizeBytes: null,
        favorited: false,
        linkedProcess: null,
      } as DriveItem);
      for (const item of contents) {
        out.push(item.parentFolderId === null ? { ...item, parentFolderId: id } : item);
      }
    }
    return out;
  };
  const projectFolder = (id: string) => ({
    title: projectNames.get(id) ?? "Project",
    iconEmoji: projectEmojis.get(id) ?? null,
    href: `/projects/${id}`,
  });

  // Build the output by iterating the registry in display order.
  // Signal ③: populate scopeAudience per the space definition.
  const result: DriveTreeScope[] = [];
  for (const space of spaces) {
    switch (space.backing) {
      case "member":
        result.push({
          id: "mine",
          label: "My Drive",
          iconEmoji: null,
          items: tagFavorites(memberItems, favIds),
          scopeAudience: "Private",
        });
        break;

      case "favorites":
        result.push({
          id: FAVORITES_SPACE_KEY,
          label: space.label,
          iconEmoji: null,
          items: hidePersonal || listOnly
            ? []
            : favoriteSpaceItems(
                [memberItems, sharedItems, labItems, coreItems, ...projectItems.values(), ...educationItems.values()],
                favIds,
              ),
          scopeAudience: "Your favorites",
        });
        break;

      case "shared-with-me":
        result.push({
          id: space.key,
          label: space.label,
          iconEmoji: null,
          items: tagFavorites(sharedItems, favIds),
          scopeAudience: "Shared with you",
        });
        break;

      case "lab-open":
        result.push({
          id: "lab",
          label: "Lab-wide",
          iconEmoji: null,
          items: tagFavorites(filteredLab, favIds),
          scopeAudience: "Everyone in the lab",
        });
        break;

      case "core-workspace":
      case "process-root": {
        const key = space.rootKey!;
        const rootId = visibleRootIds.get(key);
        if (!rootId) break;
        result.push({
          id: space.key,
          label: space.label,
          iconEmoji: null,
          items: tagFavorites(rootSpaceItems.get(key) ?? [], favIds),
          rootFolderId: rootId,
          scopeAudience: ROOT_AUDIENCE[key],
        });
        break;
      }

      case "workspace-multi":
        if ((space.key === "projects" ? mineProjectIds : space.key === ALL_PROJECTS_SPACE_KEY ? otherProjectIds : []).length > 0) {
          const ids = space.key === "projects" ? mineProjectIds : otherProjectIds;
          result.push({
            id: space.key,
            label: space.label,
            iconEmoji: null,
            items: tagFavorites(groupItems(ids, projectItems, projectEditable, projectFolder), favIds),
            scopeAudience: "Project members",
          });
        } else if (space.key === "education" && educationIds.length > 0) {
          result.push({
            id: "education",
            label: "Education",
            iconEmoji: null,
            items: tagFavorites(
              groupItems(educationIds, educationItems, educationEditable, (id) => ({
                title: educationNames.get(id) ?? "Offering",
                iconEmoji: null,
                href: `/education/${id}`,
              })),
              favIds,
            ),
            scopeAudience: "Enrolled members",
          });
        }
        break;
    }
  }
  const wanted = only === null || listOnly ? result : result.filter((scope) => only.has(scope.id));
  const shaped = wanted.map((scope) => (listOnly ? { ...scope, items: [], loaded: false } : { ...scope, items: withChildCounts(scope.items) }));
  return withOwners && !listOnly ? withOwnerNames(shaped) : shaped;
}

/** Every drive with its contents, for the move picker. */
export function loadDriveScopes(args: DriveScopeArgs): Promise<DriveTreeScope[]> {
  return loadScopes(args, { only: null });
}

/** The drive list: every drive the viewer has, with no contents. */
export function loadDriveScopeList(args: DriveScopeArgs): Promise<DriveTreeScope[]> {
  return loadScopes(args, { only: null, listOnly: true });
}

/** The named drives with their contents, loading what they share once; a drive the viewer does not have is left out. */
export function loadDriveScopeContents(args: DriveScopeArgs, scopeIds: string[]): Promise<DriveTreeScope[]> {
  return loadScopes(args, { only: new Set(scopeIds) });
}

/**
 * Load a single project's Drive scope as a `DriveTreeScope` — the same shape
 * the main Drive hub uses, scoped to one project. Used by the project hub's
 * "Drive" tab to render the shared DriveBrowser in embedded mode.
 *
 * Mirrors the per-project entries built by `loadDriveScopes` (the "Projects"
 * workspace-multi branch), with two differences:
 *   1. The items are NOT reparented under a synthetic project-folder row —
 *      they are served raw (parentFolderId null = scope root), because this
 *      scope IS the project and there is no containing "Projects" folder.
 *   2. The returned scope id is `"project:<projectId>"` so it cannot collide
 *      with the named spaces ("mine", "lab", "core", etc.) if the caller
 *      ever passes it alongside a full-drive scope list.
 */
export async function loadProjectDriveScope({
  userSub,
  projectId,
  projectName,
  projectIconEmoji,
  request,
  preloadedProjectPages,
  preloadedProjectFiles,
  withOwners = false,
}: {
  userSub: string;
  projectId: string;
  withOwners?: boolean;
  projectName: string;
  projectIconEmoji: string | null;
  request: Request;
  /** Rows the caller already fetched in `PROJECT_PAGE_SELECT` / `PROJECT_FILE_SELECT` shape. */
  preloadedProjectPages?: ProjectPageRow[];
  preloadedProjectFiles?: ProjectFileRow[];
}): Promise<DriveTreeScope> {
  const items: DriveItem[] = await loadDriveScope({
    userSub,
    scope: { kind: "Project", projectId },
    request,
    preloadedProjectPages,
    preloadedProjectFiles,
  });

  const scope = {
    id: `project:${projectId}`,
    label: projectName,
    iconEmoji: projectIconEmoji,
    items: withChildCounts(items),
    scopeAudience: "Project members",
  };
  return withOwners ? (await withOwnerNames([scope]))[0]! : scope;
}
