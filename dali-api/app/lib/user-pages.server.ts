// Per-user page state — favorites and last-visited — behind the home
// Favorites panel.
//
// Access is re-checked on read, never cached into the row. Favouriting a page
// is a bookmark, not a grant: if a doc is later restricted or moved, it drops
// out of your list silently rather than becoming a way back in.

import { prisma } from "~/lib/db.server";
import { pageOpenHref } from "~/drive/lib/page-href";
import { PAGE_ACCESS_SELECT, getPageAccessBulk, type PageShape } from "~/lib/pageAccess.server";
import { isNavbarRoute } from "~/lib/navbar-routes";
import { isAreaSubtabPath } from "~/lib/nav-areas";
import { cachedForRequest } from "~/lib/request-cache";
import { invalidateLayoutCache } from "~/lib/layout-cache.server";
import { isPrefetchRequest } from "~/lib/prefetch";
import { resolvePhotoUrl } from "~/lib/photo";

/** How a Favorites/Recent row draws its leading icon. */
export type FavoriteIconKind =
  | "page"
  | "project"
  | "person"
  | "org"
  | "offering"
  | "note"
  | "form"
  | "hiring"
  | "route";

export type FavoritePage = {
  /** Page id, or the href for a route favorite. Used as the React key. */
  id: string;
  title: string;
  iconEmoji: string | null;
  workspaceType: string;
  favorited: boolean;
  /** Where the row links. Pages resolve to /documents/:id. */
  href: string;
  /** Route favorites have no Page, so the star must target the href. */
  isRoute: boolean;
  /** Which icon the row renders — see FavoriteIcon. */
  iconKind: FavoriteIconKind;
  /** Person photo / org logo, when iconKind is person or org. */
  photoUrl?: string | null;
};

/** How many recents the panel shows once pins are accounted for. */
export const RECENT_LIMIT = 5;

// Read a few more rows than we display: some will fail the access check below
// (archived, un-shared, moved), and dropping them shouldn't leave the panel
// short. Not unbounded — a wide-open limit would re-check access on every page
// a heavy user has ever opened.
const READ_MULTIPLIER = 3;

/** Bounded read of the favorites list; far above what a person stars by hand. */
const FAVORITES_LIMIT = 200;

type Ordered = { position?: number | null; favoritedAt?: Date | null };

/** Explicit order first (nulls last), then newest-starred, for rows with no position yet. */
function byFavoriteOrder(a: Ordered, b: Ordered): number {
  const ap = a.position ?? Number.POSITIVE_INFINITY;
  const bp = b.position ?? Number.POSITIVE_INFINITY;
  if (ap !== bp) return ap < bp ? -1 : 1;
  return (b.favoritedAt?.getTime() ?? 0) - (a.favoritedAt?.getTime() ?? 0);
}

function pageHref(id: string, kind: string | undefined): string {
  if (kind === "Form") return `/forms/edit/${id}`;
  return pageOpenHref(kind, id);
}

const PAGE_SELECT = {
  ...PAGE_ACCESS_SELECT,
  title: true,
  iconEmoji: true,
  kind: true,
} as const;

async function viewable<T extends { page: PageShape }>(
  rows: T[],
  userId: string,
  limit: number,
  request?: Request,
): Promise<T[]> {
  // One batched pageShare query for all candidate pages instead of N per-page
  // fetches. getPageAccessBulk is semantically identical to calling getPageAccess
  // per row, but collapses the N round-trips into a single findMany.
  const pages = rows.map((r) => r.page);
  const accessMap = await getPageAccessBulk(userId, pages, request);
  const kept: T[] = [];
  for (let i = 0; i < rows.length && kept.length < limit; i++) {
    if (accessMap.get(rows[i].page.id)?.canView) kept.push(rows[i]);
  }
  return kept;
}

/**
 * The home panel's list: favorites first (most recently pinned first), then
 * the most recently opened pages that aren't already pinned.
 *
 * Pass `request` to dedupe within one page load: the sidebar (layout.tsx) and
 * the home Favorites panel both read this, and the per-row access checks make it
 * one of the heavier loader helpers — running it twice doubled that cost.
 */
export async function listFavoritesAndRecents(
  userId: string,
  request?: Request,
): Promise<{
  favorites: FavoritePage[];
  recents: FavoritePage[];
}> {
  if (request) {
    return cachedForRequest(request, `favoritesAndRecents:${userId}`, () =>
      computeFavoritesAndRecents(userId, request),
    );
  }
  return computeFavoritesAndRecents(userId);
}

async function computeFavoritesAndRecents(userId: string, request?: Request): Promise<{
  favorites: FavoritePage[];
  recents: FavoritePage[];
}> {
  const [routeRows, pinnedRows, recentRows, routeRecentRows] = await Promise.all([
    // Route favorites (project / person / partner-org detail pages, sub-tabs).
    // No Page to check access on — the destination re-authorises itself when
    // opened, and the worst case is a dead link the owner can un-star.
    prisma.userFavorite.findMany({
      where: { userId, favoritedAt: { not: null }, href: { not: null } },
      orderBy: [{ position: { sort: "asc", nulls: "last" } }, { favoritedAt: "desc" }],
      take: FAVORITES_LIMIT,
      select: { href: true, label: true, position: true, favoritedAt: true },
    }),
    prisma.userFavorite.findMany({
      where: { userId, favoritedAt: { not: null }, page: { is: { archivedAt: null } } },
      orderBy: [{ position: { sort: "asc", nulls: "last" } }, { favoritedAt: "desc" }],
      take: FAVORITES_LIMIT,
      select: { page: { select: PAGE_SELECT }, position: true, favoritedAt: true },
    }),
    prisma.userFavorite.findMany({
      // Pinned pages are shown above; repeating them under "Recent" would be
      // the same link twice.
      where: {
        userId,
        visitedAt: { not: null },
        favoritedAt: null,
        page: { is: { archivedAt: null } },
      },
      orderBy: { visitedAt: "desc" },
      take: RECENT_LIMIT * READ_MULTIPLIER,
      select: { page: { select: PAGE_SELECT }, visitedAt: true },
    }),
    // Recently opened routes (detail pages) that aren't pinned — the route
    // sibling of the page recents above. Merged with them below by recency.
    prisma.userFavorite.findMany({
      where: { userId, visitedAt: { not: null }, favoritedAt: null, href: { not: null } },
      orderBy: { visitedAt: "desc" },
      take: RECENT_LIMIT * READ_MULTIPLIER,
      select: { href: true, label: true, visitedAt: true },
    }),
  ]);

  // pageId is nullable now (route favorites), so narrow before the access
  // check — these two queries only ever match page rows anyway.
  const withPage = <T extends { page: unknown }>(rows: T[]) =>
    rows.filter((r): r is T & { page: PageShape } => r.page != null);

  // Canonicalize on the way out too: rows written before hrefs were
  // canonicalized can point at one project under several tab queries, and the
  // panel should list it once (most recently pinned wins, since routeRows is
  // already ordered by favoritedAt).
  const routeFavRows: ({ href: string; label: string | null } & Ordered)[] = [];
  const seenRouteFavs = new Set<string>();
  for (const row of routeRows) {
    const href = canonicalRouteHref(row.href!);
    if (isNavbarRoute(href) || seenRouteFavs.has(href)) continue;
    seenRouteFavs.add(href);
    routeFavRows.push({
      href,
      label: row.label,
      position: row.position,
      favoritedAt: row.favoritedAt,
    });
  }
  const routeFavHrefs = routeFavRows.map((r) => r.href);
  const routeRecentHrefs = routeRecentRows.map((r) => r.href!);

  const pinnedOrder = new Map<string, Ordered>(
    withPage(pinnedRows).map((r) => [r.page.id, { position: r.position, favoritedAt: r.favoritedAt }]),
  );

  const [favorites, pageRecents, resolved] = await Promise.all([
    viewable(withPage(pinnedRows), userId, FAVORITES_LIMIT, request),
    viewable(withPage(recentRows), userId, RECENT_LIMIT * READ_MULTIPLIER, request),
    resolveRouteIcons([...new Set([...routeFavHrefs, ...routeRecentHrefs])]),
  ]);

  const shape = (row: { page: PageShape }, favorited: boolean): FavoritePage => ({
    id: row.page.id,
    title: String(row.page.title ?? ""),
    iconEmoji: (row.page.iconEmoji as string | null) ?? null,
    workspaceType: String(row.page.workspaceType),
    favorited,
    href: pageHref(row.page.id, (row.page as { kind?: string }).kind),
    isRoute: false,
    iconKind: "page",
  });

  // A route row → FavoritePage using its resolved entity icon/name. Deleted
  // entities keep their favorite (stale label + generic glyph, so the owner can
  // still un-star it) but drop out of recents (dropIfMissing).
  const shapeRoute = (
    href: string,
    label: string | null,
    favorited: boolean,
    dropIfMissing: boolean,
  ): FavoritePage | null => {
    const r = resolved.get(href);
    const asRoute = (): FavoritePage => ({
      id: href,
      title: label ?? href,
      iconEmoji: null,
      workspaceType: "Route",
      favorited,
      href,
      isRoute: true,
      iconKind: "route",
    });
    if (!r || r.iconKind === "route") return asRoute();
    if (!r.found) return dropIfMissing ? null : asRoute();
    return {
      id: href,
      title: r.title ?? label ?? href,
      iconEmoji: r.iconEmoji,
      workspaceType: "Route",
      favorited,
      href,
      isRoute: true,
      iconKind: r.iconKind,
      photoUrl: r.photoUrl,
    };
  };

  const routeFavorites: { fav: FavoritePage; order: Ordered }[] = [];
  for (const r of routeFavRows) {
    const fav = shapeRoute(r.href, r.label, true, false);
    if (fav) routeFavorites.push({ fav, order: r });
  }
  const pageFavorites = favorites.map((r) => ({
    fav: shape(r, true),
    order: pinnedOrder.get(r.page.id) ?? {},
  }));
  const orderedFavorites = [...routeFavorites, ...pageFavorites]
    .sort((a, b) => byFavoriteOrder(a.order, b.order))
    .map((x) => x.fav);

  // Merge page + route recents by visit recency, then cap.
  const recentItems: { fav: FavoritePage; visitedAt: Date }[] = [
    ...pageRecents.map((r) => ({ fav: shape(r, false), visitedAt: r.visitedAt! })),
    ...routeRecentRows
      .map((r) => {
        const fav = shapeRoute(r.href!, r.label, false, true);
        return fav ? { fav, visitedAt: r.visitedAt! } : null;
      })
      .filter((x): x is { fav: FavoritePage; visitedAt: Date } => x != null),
  ];
  recentItems.sort((a, b) => b.visitedAt.getTime() - a.visitedAt.getTime());

  return {
    favorites: orderedFavorites,
    recents: recentItems.slice(0, RECENT_LIMIT).map((x) => x.fav),
  };
}

type ResolvedRoute = {
  iconKind: FavoriteIconKind;
  title: string | null;
  iconEmoji: string | null;
  photoUrl: string | null;
  /** False when the entity behind the href no longer exists. */
  found: boolean;
};

type RouteRef = { kind: "project" | "person" | "org"; id: string };

// Detail routes we resolve to a real entity icon + live name via a batched
// lookup. Sub-tab landing pages (e.g. /projects/staffing) are also
// single-segment but aren't entities, so they're excluded and fall back to
// their nav-area glyph.
function parseRouteHref(href: string): RouteRef | null {
  let path: string;
  try {
    path = new URL(href, "http://local").pathname;
  } catch {
    return null;
  }
  if (isAreaSubtabPath(path)) return null;
  const m = /^\/(projects|members|partners)\/([^/]+)$/.exec(path);
  if (!m) return null;
  const id = m[2];
  if (m[1] === "projects") return { kind: "project", id };
  if (m[1] === "members") return { kind: "person", id };
  return { kind: "org", id };
}

/**
 * The stored identity of a route favorite. Entity detail pages keep view state
 * in the query — a project hub writes `?tab=progress`, then `?task=…` — so the
 * URL as typed would star the same project once per tab, and the star would
 * read unlit (and re-star) the moment you moved to another tab. Hubs and
 * sub-tabs keep their query, where the filter is part of what's being pinned
 * (`/education?term=25F`).
 */
export function canonicalRouteHref(href: string): string {
  if (!parseRouteHref(href)) return href;
  try {
    return new URL(href, "http://local").pathname;
  } catch {
    return href;
  }
}

// Rows pointing at the same destination as `canonical` but stored with view
// state still attached, from before hrefs were canonicalized. Matched by prefix
// so today's star can clear a star set on `/projects/p1?tab=board`.
function staleVariantFilters(canonical: string) {
  if (!parseRouteHref(canonical)) return [];
  return [
    { href: { startsWith: `${canonical}?` } },
    { href: { startsWith: `${canonical}#` } },
  ];
}

// Routes that get a kind-specific glyph but no entity fetch — their name comes
// from the label captured at visit time (recordRouteVisit refreshes it), which
// is accurate enough for offerings, notes, forms and hiring pages that rarely
// rename. Keeps the per-navigation resolver to three DB round trips.
type GlyphKind = Extract<FavoriteIconKind, "offering" | "note" | "form" | "hiring">;
function glyphKindForHref(href: string): GlyphKind | null {
  let path: string;
  try {
    path = new URL(href, "http://local").pathname;
  } catch {
    return null;
  }
  if (/^\/education\/[^/]+(\/hub)?$/.test(path)) return "offering";
  if (/^\/mentorship\/notes\/[^/]+$/.test(path)) return "note";
  if (/^\/forms\/[^/]+(\/[^/]+)?$/.test(path)) return "form";
  if (path.startsWith("/hiring/")) return "hiring";
  return null;
}

/**
 * Resolve route favorites/recents to their real entity icons in three batched
 * lookups. Non-entity hrefs (hubs, sub-tabs) map to a plain "route" kind so the
 * caller can fall back to the nav-area glyph.
 */
async function resolveRouteIcons(hrefs: string[]): Promise<Map<string, ResolvedRoute>> {
  const refByHref = new Map<string, RouteRef | null>();
  const projectIds = new Set<string>();
  const personIds = new Set<string>();
  const orgIds = new Set<string>();
  for (const href of hrefs) {
    const ref = parseRouteHref(href);
    refByHref.set(href, ref);
    if (!ref) continue;
    if (ref.kind === "project") projectIds.add(ref.id);
    else if (ref.kind === "person") personIds.add(ref.id);
    else orgIds.add(ref.id);
  }

  const [projects, people, orgs] = await Promise.all([
    projectIds.size
      ? prisma.project.findMany({
          where: { id: { in: [...projectIds] } },
          select: { id: true, name: true, iconEmoji: true },
        })
      : [],
    personIds.size
      ? prisma.user.findMany({
          where: { id: { in: [...personIds] } },
          select: { id: true, firstName: true, lastName: true, photoUrl: true },
        })
      : [],
    orgIds.size
      ? prisma.partnerOrg.findMany({
          where: { id: { in: [...orgIds] } },
          select: { id: true, name: true, logoUrl: true },
        })
      : [],
  ]);

  const projMap = new Map(projects.map((p) => [p.id, p]));
  const personMap = new Map(people.map((u) => [u.id, u]));
  const orgMap = new Map(orgs.map((o) => [o.id, o]));

  const out = new Map<string, ResolvedRoute>();
  for (const [href, ref] of refByHref) {
    if (!ref) {
      // Glyph-only kinds (offering/note/form/hiring) or a plain nav route.
      const iconKind = glyphKindForHref(href) ?? "route";
      out.set(href, { iconKind, title: null, iconEmoji: null, photoUrl: null, found: true });
    } else if (ref.kind === "project") {
      const p = projMap.get(ref.id);
      out.set(href, {
        iconKind: "project",
        title: p?.name ?? null,
        iconEmoji: p?.iconEmoji ?? null,
        photoUrl: null,
        found: !!p,
      });
    } else if (ref.kind === "person") {
      const u = personMap.get(ref.id);
      out.set(href, {
        iconKind: "person",
        title: u ? `${u.firstName} ${u.lastName}`.trim() : null,
        iconEmoji: null,
        photoUrl: u?.photoUrl ?? null,
        found: !!u,
      });
    } else {
      const o = orgMap.get(ref.id);
      out.set(href, {
        iconKind: "org",
        title: o?.name ?? null,
        iconEmoji: null,
        photoUrl: o?.logoUrl ?? null,
        found: !!o,
      });
    }
  }
  // Stored photoUrl/logoUrl values are often S3 object keys that need a
  // short-lived presigned URL before a browser can load them (see photo.ts).
  // resolveRouteIcons runs in a loader, so resolve here — otherwise the raw
  // key ships to the client and the avatar <img> 404s (falls back to initials).
  await Promise.all(
    [...out.values()]
      .filter((r) => r.photoUrl)
      .map(async (r) => {
        r.photoUrl = await resolvePhotoUrl(r.photoUrl);
      }),
  );
  return out;
}

/** Hrefs this user has starred, for the subtab/hub toggles. */
export async function favoriteHrefs(userId: string): Promise<Set<string>> {
  const rows = await prisma.userFavorite.findMany({
    where: { userId, favoritedAt: { not: null }, href: { not: null } },
    select: { href: true },
  });
  return new Set(rows.map((r) => canonicalRouteHref(r.href!)));
}

/**
 * Star or un-star a URL. `label` is stored on the way in because there is no
 * row to read a name from later.
 */
export async function setRouteFavorite(
  userId: string,
  href: string,
  label: string,
  favorited: boolean,
): Promise<void> {
  const canonical = canonicalRouteHref(href);
  const favoritedAt = favorited ? new Date() : null;
  const position = favorited ? await nextFavoritePosition(userId) : null;
  // Toggling the star has to reach every row for this destination, not just the
  // canonical one: a project starred before this from one of its tabs left a
  // `?tab=` row behind, and leaving it pinned would keep a duplicate in the
  // panel that no star on the page can clear.
  const stale = staleVariantFilters(canonical);
  if (stale.length > 0) {
    await prisma.userFavorite.updateMany({
      where: { userId, favoritedAt: { not: null }, OR: stale },
      data: { favoritedAt: null, position: null },
    });
  }
  const existing = await prisma.userFavorite.findFirst({
    where: { userId, href: canonical },
    select: { id: true },
  });
  if (existing) {
    await prisma.userFavorite.update({
      where: { id: existing.id },
      data: { favoritedAt, label, position },
    });
    invalidateLayoutCache("favorites", [userId]);
    return;
  }
  await prisma.userFavorite.create({
    data: { userId, href: canonical, label, favoritedAt, position },
  });
  invalidateLayoutCache("favorites", [userId]);
}

/**
 * Note that this user just opened this page. Fire-and-forget from the loader:
 * a failure here must never cost someone the document they asked for.
 *
 * `request` is what distinguishes a real open from a prefetch: the sidebar
 * preloader warms these very pages, and counting that as a visit would rewrite
 * the Recent order it was reading from.
 */
export function recordPageVisit(userId: string, pageId: string, request: Request): void {
  if (isPrefetchRequest(request)) return;
  void prisma.userFavorite
    .upsert({
      where: { userId_pageId: { userId, pageId } },
      create: { userId, pageId, visitedAt: new Date() },
      update: { visitedAt: new Date() },
    })
    .catch((err) => {
      console.error("page visit write failed", {
        pageId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
}

/**
 * Note that this user just opened a detail route (project / person / partner
 * org). The route sibling of recordPageVisit — same fire-and-forget contract:
 * a failed bookkeeping write must never cost someone the page they asked for.
 * `label` is refreshed as a fallback name; the live entity name is preferred at
 * read time. Keyed on the (userId, href) unique so a repeat visit just bumps
 * the timestamp (leaving favoritedAt untouched if the route is also pinned).
 * Skips prefetches for the same reason recordPageVisit does.
 */
export function recordRouteVisit(
  userId: string,
  href: string,
  label: string,
  request: Request,
): void {
  if (isPrefetchRequest(request)) return;
  void prisma.userFavorite
    .upsert({
      where: { userId_href: { userId, href } },
      create: { userId, href, label, visitedAt: new Date() },
      update: { visitedAt: new Date(), label },
    })
    .catch((err) => {
      console.error("route visit write failed", {
        href,
        error: err instanceof Error ? err.message : String(err),
      });
    });
}

/**
 * Which of this user's pages are favorited, as a Set for O(1) row flagging.
 * One query per list view rather than one per row.
 */
export async function favoritePageIds(userId: string): Promise<Set<string>> {
  const rows = await prisma.userFavorite.findMany({
    where: { userId, favoritedAt: { not: null }, pageId: { not: null } },
    orderBy: [{ position: { sort: "asc", nulls: "last" } }, { favoritedAt: "desc" }],
    select: { pageId: true },
  });
  return new Set(rows.map((r) => r.pageId!));
}

/** The workspaces the viewer's favorited pages live in, so the Favorites drive loads only those drives. */
export async function favoritePageWorkspaces(userId: string) {
  const ids = [...(await favoritePageIds(userId))];
  const pages = ids.length
    ? await prisma.page.findMany({ where: { id: { in: ids } }, select: { workspaceType: true, workspaceId: true } })
    : [];
  const projects = new Set<string>();
  const offerings = new Set<string>();
  let member = false;
  let lab = false;
  let core = false;
  for (const p of pages) {
    if (p.workspaceType === "Member") member = true;
    else if (p.workspaceType === "Lab") lab = true;
    else if (p.workspaceType === "Core") core = true;
    else if (p.workspaceType === "Project" && p.workspaceId) projects.add(p.workspaceId);
    else if (p.workspaceType === "EducationOffering" && p.workspaceId) offerings.add(p.workspaceId);
  }
  return { member, lab, core, projects, offerings };
}

/** Whether this user has pinned this page. */
export async function isFavorited(userId: string, pageId: string): Promise<boolean> {
  const row = await prisma.userFavorite.findUnique({
    where: { userId_pageId: { userId, pageId } },
    select: { favoritedAt: true },
  });
  return row?.favoritedAt != null;
}

/**
 * Pin or unpin. Callers must confirm the user can view the page first — this
 * writes without checking, so that the gate lives with the route that knows
 * why it's allowed.
 */
export async function setFavorite(
  userId: string,
  pageId: string,
  favorited: boolean,
): Promise<void> {
  const favoritedAt = favorited ? new Date() : null;
  const position = favorited ? await nextFavoritePosition(userId) : null;
  await prisma.userFavorite.upsert({
    where: { userId_pageId: { userId, pageId } },
    create: { userId, pageId, favoritedAt, position },
    update: { favoritedAt, position },
  });
  invalidateLayoutCache("favorites", [userId]);
}

async function nextFavoritePosition(userId: string): Promise<number> {
  const top = await prisma.userFavorite.aggregate({
    where: { userId, favoritedAt: { not: null } },
    _max: { position: true },
  });
  return (top._max.position ?? -1) + 1;
}

/**
 * Persist a drag-reorder. `ids` are FavoritePage.id values (page id, or the
 * canonical href for a route). Ids that aren't one of the caller's favorites are
 * skipped, so positions stay dense over the rows that actually moved.
 */
export async function reorderFavorites(userId: string, ids: string[]): Promise<void> {
  const rows = await prisma.userFavorite.findMany({
    where: { userId, favoritedAt: { not: null } },
    orderBy: [{ position: { sort: "asc", nulls: "last" } }, { favoritedAt: "desc" }],
    select: { id: true, pageId: true, href: true },
  });
  const rowByKey = new Map<string, string>();
  for (const r of rows) {
    const key = r.pageId ?? (r.href ? canonicalRouteHref(r.href) : null);
    if (key && !rowByKey.has(key)) rowByKey.set(key, r.id);
  }
  const seen = new Set<string>();
  const rowIds: string[] = [];
  for (const id of ids) {
    const rowId = rowByKey.get(id);
    if (!rowId || seen.has(rowId)) continue;
    seen.add(rowId);
    rowIds.push(rowId);
  }
  if (rowIds.length === 0) return;
  // Favorites the client didn't list (hidden by an access check, or starred in
  // another window) keep their relative order after the reordered ones.
  for (const r of rows) if (!seen.has(r.id)) rowIds.push(r.id);
  await prisma.$transaction(
    rowIds.map((id, position) =>
      prisma.userFavorite.updateMany({ where: { id, userId }, data: { position } }),
    ),
  );
  invalidateLayoutCache("favorites", [userId]);
}

export type StarTarget =
  | { kind: "page"; pageId: string }
  | { kind: "route"; href: string };

/** Classify an in-app URL: documents, forms, whiteboards and slide decks are Pages; the rest are routes. */
export function starTargetForUrl(url: string): StarTarget {
  let path: string;
  try {
    path = new URL(url, "http://local").pathname;
  } catch {
    return { kind: "route", href: url };
  }
  const m = /^\/(?:documents|forms\/edit|whiteboard|slides)\/([^/]+)\/?$/.exec(path);
  return m ? { kind: "page", pageId: decodeURIComponent(m[1]) } : { kind: "route", href: url };
}
