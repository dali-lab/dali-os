// Single source of truth for page-level access decisions.
//
// An item's access is its workspace base plus the union of named PageShares
// and General access (linkAccess) on the item and every ancestor, walking up
// until, and including, the nearest limited folder (scopeKind set). Nothing
// above a limited folder applies, and inside one only named shares add: General
// access is ignored on the limited folder and everything below it. Shares and
// General access only ever add. Notebook tabs are one case of the same walk.
//
// canComment = canView (anyone who can read the doc can comment) for role-based
// access; shares carry their exact tier.
//
// Archived pages are denied unless the caller passes `includeArchived`.

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember, isLabMember } from "~/lib/roles";
import { partnerHasProjectAccess, partnerOrgIdsForUser } from "~/partners/lib/partner-access";
import { groupIdsForUser, permissionAtLeast } from "~/lib/page-sharing.server";
import { resolveGeneralAccess, type GeneralAccess } from "~/lib/general-access";
import { offeringSpaceState, projectSpaceState } from "~/lib/space-access.server";
import type { SharePermission, LinkAccess, ScopeKind } from "~/generated/prisma/client";

export type AccessSource = {
  principal: { type: "user" | "group" | "link" | "space"; id?: string; linkAccess?: LinkAccess };
  permission: SharePermission;
  from: "space" | "folder" | "direct";
  folderId?: string;
  folderTitle?: string;
};

export interface PageAccessResult {
  canView: boolean;
  canEdit: boolean;
  canComment: boolean;
  sources?: AccessSource[];
  /** With `withSources`: the item sits in or is a limited folder. */
  limited?: boolean;
  /** With `withSources`: the general access in force once Inherit is resolved. */
  generalAccess?: GeneralAccess;
}

export interface PageAccessOptions {
  /**
   * Resolve a trashed page's access from its normal rules instead of denying
   * outright. Off by default, which is what keeps collab and comments shut on
   * an archived page. Only surfaces that exist to act on trashed items pass it:
   * the Drive trash (listing, restore, purge — a doc nobody may access can
   * neither be listed nor restored) and the meeting-note carve-out in
   * documents.$pageId, which downgrades the result to read-only itself.
   */
  includeArchived?: boolean;
  /**
   * Compute the access the viewer would have with every named PageShare
   * removed: workspace role rules plus General access (link) only. Lets the
   * Drive's "Shared with me" tell a page reached by name from one the viewer
   * already sees through membership or a link.
   */
  ignoreShares?: boolean;
  /** Also return where the access comes from (space, folder, or direct), for the Drive's access panel. */
  withSources?: boolean;
}

export interface PageShape {
  id: string;
  workspaceType: string;
  workspaceId: string | null;
  archivedAt?: Date | null;
  createdById?: string | null;
  partnerVisible?: boolean | null;
  profileVisible?: boolean | null;
  labListing?: string | null;
  linkAccess?: string | null;
  linkPermission?: string | null;
  [key: string]: unknown;
}

/** Every Page column `computePageAccessCore` reads. Select all of it wherever a row is passed to `getPageAccess`/`getPageAccessBulk`. */
export const PAGE_ACCESS_SELECT = {
  id: true,
  workspaceType: true,
  workspaceId: true,
  parentPageId: true,
  archivedAt: true,
  createdById: true,
  partnerVisible: true,
  profileVisible: true,
  labListing: true,
  linkAccess: true,
  linkPermission: true,
  scopeKind: true,
  scopeGroupId: true,
  scopePermission: true,
} as const;

const DENIED: PageAccessResult = {
  canView: false,
  canEdit: false,
  canComment: false,
};
const FULL: PageAccessResult = { canView: true, canEdit: true, canComment: true };
// Role-based read access (lab member on a project doc, public-visible note viewer,
// etc.): may read and comment but not edit. Matches the pre-tier rule that anyone
// who can see a doc can comment on it.
const VIEW_COMMENT: PageAccessResult = {
  canView: true,
  canEdit: false,
  canComment: true,
};

/** The access a named share / general-access tier confers, on its own. */
function permToAccess(level: SharePermission): PageAccessResult {
  switch (level) {
    case "View":
      return { canView: true, canEdit: false, canComment: false };
    case "Comment":
      return { canView: true, canEdit: false, canComment: true };
    case "Edit":
    case "FullAccess":
      return { canView: true, canEdit: true, canComment: true };
  }
}

/** Field-wise OR — a share/link grant only ever adds access, never removes it. */
function merge(a: PageAccessResult, b: PageAccessResult): PageAccessResult {
  return {
    canView: a.canView || b.canView,
    canEdit: a.canEdit || b.canEdit,
    canComment: a.canComment || b.canComment,
  };
}

function higher(a: SharePermission | null, b: SharePermission): SharePermission {
  if (!a) return b;
  return permissionAtLeast(a, b) ? a : b;
}

export const MAX_ANCESTOR_WALK = 8;

export type AncestorRow = {
  id: string;
  title?: string;
  parentPageId: string | null;
  scopeKind: ScopeKind | null;
  scopeGroupId: string | null;
  scopePermission: SharePermission | null;
  createdById: string | null;
};

/**
 * The governing scope of every page in `rows`, computed in-process: the page
 * itself when it carries a scopeKind, otherwise its nearest scoped ancestor,
 * otherwise null. A parent missing from `rows` ends the walk with null, the
 * same as the DB walk reaching the root. Bounded by MAX_ANCESTOR_WALK like
 * findGoverningScope, so both agree on pathologically deep trees.
 */
export function governingScopeMap<R extends AncestorRow>(
  rows: ReadonlyArray<R>,
): Map<string, R | null> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const result = new Map<string, R | null>();
  for (const row of rows) {
    if (row.scopeKind !== null) {
      result.set(row.id, row);
      continue;
    }
    let found: R | null = null;
    let id = row.parentPageId;
    let steps = 0;
    while (id !== null && steps < MAX_ANCESTOR_WALK) {
      const ancestor = byId.get(id);
      if (!ancestor) break;
      if (ancestor.scopeKind !== null) {
        found = ancestor;
        break;
      }
      id = ancestor.parentPageId;
      steps++;
    }
    result.set(row.id, found);
  }
  return result;
}

/**
 * The governing scope for one page whose fields are in hand: the page itself
 * when it carries a scope, otherwise the nearest scoped ancestor (one DB query
 * per level), otherwise null.
 */
export async function findGoverningScopeFor(page: AncestorRow): Promise<AncestorRow | null> {
  if (page.scopeKind !== null) return page;
  return findGoverningScope(page.parentPageId);
}

async function findGoverningScope(
  startParentId: string | null,
): Promise<AncestorRow | null> {
  let id: string | null = startParentId;
  let steps = 0;
  while (id !== null && steps < MAX_ANCESTOR_WALK) {
    const row = await prisma.page.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        parentPageId: true,
        scopeKind: true,
        scopeGroupId: true,
        scopePermission: true,
        createdById: true,
      },
    });
    if (!row) break;
    if (row.scopeKind !== null) return row; // governing folder found
    id = row.parentPageId;
    steps++;
  }
  return null;
}

export type AccessLayerRow = {
  id: string;
  title?: string | null;
  parentPageId: string | null;
  linkAccess?: string | null;
  linkPermission?: string | null;
  scopeKind?: ScopeKind | string | null;
};

type ShareRow = { pageId?: string; principalType: string; principalId: string; permission: SharePermission };

const LAYER_SELECT = {
  id: true,
  title: true,
  parentPageId: true,
  linkAccess: true,
  linkPermission: true,
  scopeKind: true,
} as const;

function toLayer(page: PageShape): AccessLayerRow {
  return {
    id: page.id,
    title: (page.title as string | null | undefined) ?? null,
    parentPageId: (page.parentPageId as string | null | undefined) ?? null,
    linkAccess: page.linkAccess ?? null,
    linkPermission: page.linkPermission ?? null,
    scopeKind: (page.scopeKind as ScopeKind | null | undefined) ?? null,
  };
}

const isLimited = (row: AccessLayerRow) => row.scopeKind != null;

/** The rows in `rows` keyed by id, for callers that already hold a drive's pages and want no ancestor queries. */
export function layerRowsById(rows: ReadonlyArray<AccessLayerRow>): Map<string, AccessLayerRow> {
  return new Map(rows.map((r) => [r.id, r]));
}

function walkChain(
  startId: string,
  rows: ReadonlyMap<string, AccessLayerRow>,
  absent: ReadonlySet<string>,
): { chain: AccessLayerRow[]; missing: string | null } {
  const first = rows.get(startId);
  if (!first) return { chain: [], missing: null };
  const chain = [first];
  if (isLimited(first)) return { chain, missing: null };
  let cursor = first.parentPageId;
  for (let steps = 0; cursor !== null && steps < MAX_ANCESTOR_WALK; steps++) {
    const row = rows.get(cursor);
    if (!row) return { chain, missing: absent.has(cursor) ? null : cursor };
    chain.push(row);
    if (isLimited(row)) break;
    cursor = row.parentPageId;
  }
  return { chain, missing: null };
}

/**
 * Each page's own row and its ancestors up to and including the nearest
 * limited folder, nearest first. Ancestors load one level per query for the
 * whole batch, so the cost is bounded by the depth cap, never by page count.
 */
async function loadAccessChains(
  pages: ReadonlyArray<PageShape>,
  known?: ReadonlyMap<string, AccessLayerRow>,
): Promise<Map<string, AccessLayerRow[]>> {
  const rows = new Map<string, AccessLayerRow>(known ?? []);
  for (const page of pages) rows.set(page.id, toLayer(page));
  const absent = new Set<string>();
  const chains = new Map<string, AccessLayerRow[]>();
  for (let round = 0; round <= MAX_ANCESTOR_WALK + 1; round++) {
    const missing = new Set<string>();
    for (const page of pages) {
      const walked = walkChain(page.id, rows, absent);
      chains.set(page.id, walked.chain);
      if (walked.missing) missing.add(walked.missing);
    }
    if (missing.size === 0) break;
    const fetched = await prisma.page.findMany({
      where: { id: { in: [...missing] } },
      select: LAYER_SELECT,
    });
    for (const row of fetched) rows.set(row.id, row);
    for (const id of missing) if (!rows.has(id)) absent.add(id);
  }
  return chains;
}

async function loadShares(
  chains: Iterable<AccessLayerRow[]>,
  userSub: string,
  groupIds: string[],
): Promise<Map<string, ShareRow[]>> {
  const ids = new Set<string>();
  for (const chain of chains) for (const layer of chain) ids.add(layer.id);
  const byPage = new Map<string, ShareRow[]>();
  if (ids.size === 0) return byPage;
  const rows = await prisma.pageShare.findMany({
    where: {
      pageId: { in: [...ids] },
      OR: [
        { principalType: "User", principalId: userSub },
        ...(groupIds.length ? [{ principalType: "Group" as const, principalId: { in: groupIds } }] : []),
      ],
    },
    select: { pageId: true, principalType: true, principalId: true, permission: true },
  });
  for (const row of rows) {
    const list = byPage.get(row.pageId);
    if (list) list.push(row);
    else byPage.set(row.pageId, [row]);
  }
  return byPage;
}

type LayerGrant = {
  level: SharePermission | null;
  limited: boolean;
  sources: AccessSource[];
  generalAccess: GeneralAccess;
};

async function linkTier(
  layer: { linkAccess: string; linkPermission: string },
  userSub: string,
  request: Request | undefined,
  roleMemo: Map<string, Promise<boolean>>,
): Promise<SharePermission | null> {
  const tier = layer.linkPermission as SharePermission;
  const memo = (key: string, check: () => Promise<boolean>) => {
    let hit = roleMemo.get(key);
    if (!hit) {
      hit = check();
      roleMemo.set(key, hit);
    }
    return hit;
  };
  switch (layer.linkAccess as LinkAccess) {
    case "LabMembers":
      return (await memo("lab", () => isLabMember(userSub, request))) ? tier : null;
    case "SignedIn":
      return tier;
    case "Partners":
      return (await memo("partner", async () => (await partnerOrgIdsForUser(userSub)).length > 0)) ? tier : null;
    case "Public":
      return "View";
    default:
      return null;
  }
}

async function layerGrant(
  chain: AccessLayerRow[],
  sharesByPage: ReadonlyMap<string, ShareRow[]>,
  userSub: string,
  groupIds: string[],
  request: Request | undefined,
  options: PageAccessOptions | undefined,
  workspaceType: string | null | undefined,
): Promise<LayerGrant> {
  const limited = chain.length > 0 && isLimited(chain[chain.length - 1]);
  const roleMemo = new Map<string, Promise<boolean>>();
  const sources: AccessSource[] = [];
  let level: SharePermission | null = null;
  const add = (permission: SharePermission, source: Omit<AccessSource, "permission" | "from" | "folderId" | "folderTitle">, index: number, layer: AccessLayerRow) => {
    level = higher(level, permission);
    if (!options?.withSources) return;
    sources.push({
      ...source,
      permission,
      from: index === 0 ? "direct" : "folder",
      ...(index === 0 ? {} : { folderId: layer.id, folderTitle: layer.title ?? "" }),
    });
  };
  for (const [index, layer] of chain.entries()) {
    if (!options?.ignoreShares) {
      for (const row of sharesByPage.get(layer.id) ?? []) {
        const mine =
          (row.principalType === "User" && row.principalId === userSub) ||
          (row.principalType === "Group" && groupIds.includes(row.principalId));
        if (!mine) continue;
        add(row.permission, { principal: { type: row.principalType === "User" ? "user" : "group", id: row.principalId } }, index, layer);
      }
    }
  }
  const resolved = resolveGeneralAccess(chain, workspaceType);
  if (!limited) {
    const tier = await linkTier(resolved, userSub, request, roleMemo);
    if (tier) {
      const principal = { type: "link" as const, linkAccess: resolved.linkAccess };
      if (resolved.index >= 0) add(tier, { principal }, resolved.index, chain[resolved.index]);
      else {
        level = higher(level, tier);
        if (options?.withSources) sources.push({ principal, permission: tier, from: "space" });
      }
    }
  }
  const generalAccess: GeneralAccess = limited
    ? { linkAccess: "Restricted", linkPermission: "View" }
    : { linkAccess: resolved.linkAccess, linkPermission: resolved.linkPermission };
  return { level, limited, sources, generalAccess };
}

function tierOf(access: PageAccessResult): SharePermission {
  if (access.canEdit) return "Edit";
  if (access.canComment) return "Comment";
  return "View";
}

/** Whether this viewer ignores a limited folder. Core includes Admin. */
function bypassesLimit(core: boolean): boolean {
  return core;
}

/** An ended space is view-only for everyone, shares and Core included. */
function readOnlyIf(readOnly: boolean, result: PageAccessResult): PageAccessResult {
  return readOnly ? { ...result, canEdit: false } : result;
}

async function computePageAccessCore(
  userSub: string,
  page: PageShape,
  request: Request | undefined,
  chain: AccessLayerRow[],
  sharesByPage: ReadonlyMap<string, ShareRow[]>,
  groupIds: string[],
  options?: PageAccessOptions,
): Promise<PageAccessResult> {
  if (page.archivedAt != null && !options?.includeArchived) return DENIED;

  const grant = await layerGrant(chain, sharesByPage, userSub, groupIds, request, options, page.workspaceType);
  const extra = grant.level ? permToAccess(grant.level) : DENIED;

  const finish = (base: PageAccessResult): PageAccessResult => {
    const merged = merge(base, extra);
    if (!options?.withSources) return merged;
    const sources = base.canView
      ? [{ principal: { type: "space" as const }, permission: tierOf(base), from: "space" as const }, ...grant.sources]
      : grant.sources;
    return { ...merged, sources, limited: grant.limited, generalAccess: grant.generalAccess };
  };

  if (page.workspaceType === "Member") {
    let base = DENIED;
    if (page.workspaceId === userSub) {
      base = FULL;
    } else if (page.profileVisible || page.labListing === "Listed") {
      base = VIEW_COMMENT;
    }
    return finish(base);
  }

  const core = await isCore(userSub, request);

  if (page.workspaceType === "Core") {
    return finish(core ? FULL : DENIED);
  }

  const projectSpace =
    page.workspaceType === "Project" && page.workspaceId ? await projectSpaceState(userSub, page.workspaceId, request) : null;
  const offeringSpace =
    page.workspaceType === "EducationOffering" && page.workspaceId
      ? await offeringSpaceState(userSub, page.workspaceId, request)
      : null;
  const ended = !core && (projectSpace?.archived === true || offeringSpace?.archived === true);

  if (grant.limited) {
    return readOnlyIf(ended, finish(bypassesLimit(core) || page.createdById === userSub ? FULL : DENIED));
  }

  if (page.workspaceType === "Lab") {
    return finish(core || page.createdById === userSub ? FULL : DENIED);
  }

  if (projectSpace && page.workspaceId) {
    const space = projectSpace;
    let base = DENIED;
    if (core) {
      base = FULL;
    } else if (await isProjectMember(userSub, page.workspaceId, request)) {
      base = space.archived || space.earlierOnly ? VIEW_COMMENT : FULL;
    } else if (space.archived && space.pastReader) {
      base = VIEW_COMMENT;
    } else if (page.partnerVisible && (await partnerHasProjectAccess(userSub, page.workspaceId))) {
      base = VIEW_COMMENT;
    } else if (await isLabMember(userSub, request)) {
      base = VIEW_COMMENT;
    }
    return readOnlyIf(ended, finish(base));
  }

  if (offeringSpace) {
    const space = offeringSpace;
    let base = DENIED;
    if (core) {
      base = FULL;
    } else if (space.instructor) {
      base = space.archived ? VIEW_COMMENT : FULL;
    } else if (space.archived && space.pastReader) {
      base = VIEW_COMMENT;
    } else if (await isLabMember(userSub, request)) {
      base = VIEW_COMMENT;
    }
    return readOnlyIf(ended, finish(base));
  }

  return finish(DENIED);
}

/**
 * Compute access for a user on a page whose fields are already loaded.
 * Pass the page object directly when you already have the row.
 */
export async function getPageAccess(
  userSub: string,
  page: PageShape,
  request?: Request,
  options?: PageAccessOptions,
): Promise<PageAccessResult>;

/** Convenience overload: fetch the page by id, then compute access. */
export async function getPageAccess(
  userSub: string,
  pageId: string,
  request?: Request,
  options?: PageAccessOptions,
): Promise<PageAccessResult>;

export async function getPageAccess(
  userSub: string,
  pageOrId: PageShape | string,
  request?: Request,
  options?: PageAccessOptions,
): Promise<PageAccessResult> {
  let page: PageShape;
  if (typeof pageOrId === "string") {
    const row = await prisma.page.findUnique({
      where: { id: pageOrId },
      select: PAGE_ACCESS_SELECT,
    });
    if (!row) return DENIED;
    page = row;
  } else {
    page = pageOrId;
  }
  const result = await getPageAccessBulk(userSub, [page], request, options);
  return result.get(page.id) ?? DENIED;
}

/**
 * Access for a list of pages in a fixed number of queries: one per ancestor
 * level for the batch, plus one for the viewer's shares across every page and
 * ancestor. The result for each page is identical to `getPageAccess`; callers
 * must pass the full PageShape (PAGE_ACCESS_SELECT). A caller that already
 * holds the drive's rows passes them as `known` so ancestors in that set cost
 * no query.
 */
export async function getPageAccessBulk(
  userId: string,
  pages: PageShape[],
  request?: Request,
  options?: PageAccessOptions,
  known?: ReadonlyMap<string, AccessLayerRow>,
): Promise<Map<string, PageAccessResult>> {
  const result = new Map<string, PageAccessResult>();
  if (pages.length === 0) return result;

  const live = pages.filter((p) => {
    const denied = p.archivedAt != null && !options?.includeArchived;
    if (denied) result.set(p.id, DENIED);
    return !denied;
  });
  if (live.length === 0) return result;

  const [chains, groupIds] = await Promise.all([loadAccessChains(live, known), groupIdsForUser(userId, request)]);
  const sharesByPage = options?.ignoreShares
    ? new Map<string, ShareRow[]>()
    : await loadShares(chains.values(), userId, groupIds);

  await Promise.all(
    live.map(async (page) => {
      result.set(
        page.id,
        await computePageAccessCore(userId, page, request, chains.get(page.id) ?? [toLayer(page)], sharesByPage, groupIds, options),
      );
    }),
  );
  return result;
}

/** Whether the page's own general access, or a share on the page itself, admits the viewer. Folders above are ignored. */
export async function admittedByOwnSharing(userSub: string, page: PageShape, request?: Request): Promise<boolean> {
  const groupIds = await groupIdsForUser(userSub, request);
  const share = await prisma.pageShare.findFirst({
    where: {
      pageId: page.id,
      OR: [
        { principalType: "User", principalId: userSub },
        ...(groupIds.length ? [{ principalType: "Group" as const, principalId: { in: groupIds } }] : []),
      ],
    },
    select: { id: true },
  });
  if (share) return true;
  if (!page.linkAccess || page.linkAccess === "Inherit") return false;
  const layer = { linkAccess: page.linkAccess, linkPermission: page.linkPermission ?? "View" };
  return (await linkTier(layer, userSub, request, new Map())) !== null;
}

/** The widest group who can all open the page with no named share, or null when it's narrower than Core. */
export async function pageAudience(page: PageShape): Promise<"lab" | "core" | null> {
  if (page.archivedAt != null) return null;
  const chain = (await loadAccessChains([page])).get(page.id) ?? [toLayer(page)];
  if (isLimited(chain[chain.length - 1])) return null;
  if ((page.workspaceType === "Project" || page.workspaceType === "EducationOffering") && page.workspaceId) return "lab";
  const { linkAccess } = resolveGeneralAccess(chain, page.workspaceType);
  if (linkAccess === "LabMembers" || linkAccess === "SignedIn" || linkAccess === "Public") return "lab";
  return page.workspaceType === "Core" ? "core" : null;
}

/** The general access in force for a page with Inherit resolved, and Restricted inside a limited folder. */
export async function resolvePageGeneralAccess(page: PageShape): Promise<GeneralAccess> {
  const chain = (await loadAccessChains([page])).get(page.id) ?? [toLayer(page)];
  if (isLimited(chain[chain.length - 1])) return { linkAccess: "Restricted", linkPermission: "View" };
  const { linkAccess, linkPermission } = resolveGeneralAccess(chain, page.workspaceType);
  return { linkAccess, linkPermission };
}
