import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/layout-cache.server", () => ({ invalidateLayoutCache: vi.fn() }));
vi.mock("~/lib/pageAccess.server", async (importOriginal) => {
  const getPageAccess = vi.fn();
  return {
    ...(await importOriginal<typeof import("~/lib/pageAccess.server")>()),
    getPageAccess,
    // Delegates to the getPageAccess mock per page so existing per-page mock
    // setups drive the batched path unchanged.
    getPageAccessBulk: vi.fn(async (userId: string, pages: Array<{ id: string }>) => {
      const m = new Map();
      for (const p of pages) m.set(p.id, await getPageAccess(userId, p));
      return m;
    }),
  };
});

import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { invalidateLayoutCache } from "~/lib/layout-cache.server";
import {
  favoriteHrefs,
  favoritePageWorkspaces,
  listFavoritesAndRecents,
  reorderFavorites,
  setFavorite,
  starTargetForUrl,
  setRouteFavorite,
} from "~/lib/user-pages.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const mockAccess = getPageAccess as unknown as ReturnType<typeof vi.fn>;

const USER = "user-1";

function page(id: string) {
  return { page: { id, title: id, iconEmoji: null, workspaceType: "Lab" } };
}

/**
 * Queue the four findMany calls in loader order: route favorites, page
 * favorites, page recents, then route recents. Recents carry a visitedAt so the
 * merge can order them; page recents get later timestamps than route recents so
 * the existing "keeps the query's order" expectations hold.
 */
function rows(
  favorites: string[],
  recents: string[],
  routes: { href: string; label: string }[] = [],
  routeRecents: { href: string; label: string }[] = [],
) {
  mockPrisma.userFavorite.findMany
    .mockResolvedValueOnce(routes)
    .mockResolvedValueOnce(favorites.map(page))
    .mockResolvedValueOnce(
      recents.map((id, i) => ({ ...page(id), visitedAt: new Date(2_000_000_000_000 - i) })),
    )
    .mockResolvedValueOnce(
      routeRecents.map((r, i) => ({ ...r, visitedAt: new Date(1_000_000_000_000 - i) })),
    );
}

const allowAll = () =>
  mockAccess.mockResolvedValue({ canView: true, canEdit: true, canComment: true });

beforeEach(() => {
  vi.clearAllMocks();
  allowAll();
});

describe("listFavoritesAndRecents", () => {
  it("keeps the query's order — favorites and recents are already sorted", async () => {
    rows(["fav-1", "fav-2"], ["recent-1", "recent-2"]);
    const { favorites, recents } = await listFavoritesAndRecents(USER);
    expect(favorites.map((p) => p.id)).toEqual(["fav-1", "fav-2"]);
    expect(recents.map((p) => p.id)).toEqual(["recent-1", "recent-2"]);
  });

  it.each([
    ["FreeForm", "/documents/p1"],
    ["Form", "/forms/edit/p1"],
    ["Whiteboard", "/whiteboard/p1"],
  ])("links a %s favorite to %s", async (kind, href) => {
    mockPrisma.userFavorite.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ page: { ...page("p1").page, kind } }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const { favorites } = await listFavoritesAndRecents(USER);
    expect(favorites[0].href).toBe(href);
  });

  it("marks favorites so the caller can tell the two lists apart", async () => {
    rows(["fav-1"], ["recent-1"]);
    const { favorites, recents } = await listFavoritesAndRecents(USER);
    expect(favorites[0].favorited).toBe(true);
    expect(recents[0].favorited).toBe(false);
  });

  it("asks the database to exclude favorites from recents, so no page is listed twice", async () => {
    rows(["fav-1"], []);
    await listFavoritesAndRecents(USER);
    const recentsQuery = mockPrisma.userFavorite.findMany.mock.calls[2][0];
    expect(recentsQuery.where.favoritedAt).toBeNull();
    expect(recentsQuery.where.visitedAt).toEqual({ not: null });
  });

  it("skips archived pages in both lists", async () => {
    rows([], []);
    await listFavoritesAndRecents(USER);
    // calls[0] (route favorites) and calls[3] (route recents) have no page
    // relation to filter — only the two page queries do.
    for (const call of mockPrisma.userFavorite.findMany.mock.calls.slice(1, 3)) {
      expect(call[0].where.page).toEqual({ is: { archivedAt: null } });
    }
  });

  it("caps recents at five even when more rows come back", async () => {
    rows([], ["r1", "r2", "r3", "r4", "r5", "r6", "r7"]);
    const { recents } = await listFavoritesAndRecents(USER);
    expect(recents).toHaveLength(5);
  });

  it("drops pages the viewer can no longer open", async () => {
    rows([], ["visible", "revoked", "also-visible"]);
    mockAccess.mockImplementation(async (_user: string, p: { id: string }) => ({
      canView: p.id !== "revoked",
      canEdit: false,
      canComment: false,
    }));
    const { recents } = await listFavoritesAndRecents(USER);
    expect(recents.map((p) => p.id)).toEqual(["visible", "also-visible"]);
  });

  it("still returns five when some rows fail the access check", async () => {
    // Over-reads exist precisely so a revoked page doesn't leave the panel short.
    rows([], ["bad", "r1", "r2", "bad", "r3", "r4", "r5", "r6"]);
    mockAccess.mockImplementation(async (_user: string, p: { id: string }) => ({
      canView: p.id !== "bad",
      canEdit: false,
      canComment: false,
    }));
    const { recents } = await listFavoritesAndRecents(USER);
    expect(recents.map((p) => p.id)).toEqual(["r1", "r2", "r3", "r4", "r5"]);
  });
});

describe("route favorites", () => {
  it("lists starred URLs alongside starred pages", async () => {
    rows(["fav-page"], [], [{ href: "/projects/p1", label: "Hood Museum AR" }]);
    const { favorites } = await listFavoritesAndRecents(USER);
    expect(favorites.map((f) => f.href)).toEqual(["/projects/p1", "/documents/fav-page"]);
  });

  it("resolves a favorited project route to its real icon and live name", async () => {
    rows([], [], [{ href: "/projects/p1", label: "stale label" }]);
    mockPrisma.project.findMany.mockResolvedValueOnce([
      { id: "p1", name: "Hood Museum AR", iconEmoji: "🏛️" },
    ]);
    const { favorites } = await listFavoritesAndRecents(USER);
    expect(favorites[0].iconKind).toBe("project");
    expect(favorites[0].iconEmoji).toBe("🏛️");
    expect(favorites[0].title).toBe("Hood Museum AR");
  });

  it("uses the stored label, since a route has no row to read a title from", async () => {
    rows([], [], [{ href: "/projects/p1?tab=board", label: "Tasks" }]);
    const { favorites } = await listFavoritesAndRecents(USER);
    expect(favorites[0].title).toBe("Tasks");
    expect(favorites[0].isRoute).toBe(true);
  });

  it("falls back to the href when no label was stored", async () => {
    rows([], [], [{ href: "/projects/p1", label: null as unknown as string }]);
    const { favorites } = await listFavoritesAndRecents(USER);
    expect(favorites[0].title).toBe("/projects/p1");
  });

  it("merges recently opened routes into recents alongside pages", async () => {
    // Page recents carry later timestamps (see rows helper), so they sort first.
    rows([], ["r1"], [], [{ href: "/projects/p1", label: "Hood Museum AR" }]);
    mockPrisma.project.findMany.mockResolvedValueOnce([
      { id: "p1", name: "Hood Museum AR", iconEmoji: null },
    ]);
    const { recents } = await listFavoritesAndRecents(USER);
    expect(recents.map((r) => r.href)).toEqual(["/documents/r1", "/projects/p1"]);
    expect(recents.find((r) => r.isRoute)?.title).toBe("Hood Museum AR");
  });

  it("drops a route recent whose entity no longer exists", async () => {
    rows([], [], [], [{ href: "/projects/gone", label: "Deleted" }]);
    // project.findMany defaults to [] — the entity resolves to not-found.
    const { recents } = await listFavoritesAndRecents(USER);
    expect(recents).toHaveLength(0);
  });

  it("gives offering/form/hiring/note recents a kind glyph and keeps the label", async () => {
    rows([], [], [], [
      { href: "/education/o1", label: "Intro to Design" },
      { href: "/education/o2/hub", label: "Studio" },
      { href: "/forms/f1", label: "Applications" },
      { href: "/forms/responses/f2", label: "Feedback responses" },
      { href: "/hiring/lead/cycle/c1", label: "26F Hiring" },
    ]);
    const { recents } = await listFavoritesAndRecents(USER);
    const kind = Object.fromEntries(recents.map((r) => [r.href, r.iconKind]));
    expect(kind["/education/o1"]).toBe("offering");
    expect(kind["/education/o2/hub"]).toBe("offering");
    expect(kind["/forms/f1"]).toBe("form");
    expect(kind["/forms/responses/f2"]).toBe("form");
    expect(kind["/hiring/lead/cycle/c1"]).toBe("hiring");
    expect(recents.find((r) => r.href === "/education/o1")?.title).toBe("Intro to Design");
  });

  it("queries unpinned route recents (favoritedAt null, href set)", async () => {
    rows([], [], [], [{ href: "/members/m1", label: "Ada" }]);
    mockPrisma.user.findMany.mockResolvedValueOnce([]);
    await listFavoritesAndRecents(USER);
    const routeRecentsQuery = mockPrisma.userFavorite.findMany.mock.calls[3][0];
    expect(routeRecentsQuery.where.favoritedAt).toBeNull();
    expect(routeRecentsQuery.where.visitedAt).toEqual({ not: null });
    expect(routeRecentsQuery.where.href).toEqual({ not: null });
  });

  it("drops navbar route favorites (home, settings, hub pages)", async () => {
    rows(
      [],
      [],
      [
        { href: "/", label: "Home" },
        { href: "/settings", label: "Settings" },
        { href: "/projects/p1", label: "Hood Museum AR" },
      ],
    );
    const { favorites } = await listFavoritesAndRecents(USER);
    expect(favorites.map((f) => f.href)).toEqual(["/projects/p1"]);
  });

  it("re-stars an existing row rather than creating a duplicate", async () => {
    mockPrisma.userFavorite.findFirst.mockResolvedValue({ id: "row-1" });
    await setRouteFavorite(USER, "/projects/p1", "Hood", true);
    expect(mockPrisma.userFavorite.create).not.toHaveBeenCalled();
    expect(mockPrisma.userFavorite.update.mock.calls[0][0].data.favoritedAt).toBeInstanceOf(Date);
  });

  it("refreshes the label on re-star, so a renamed destination catches up", async () => {
    mockPrisma.userFavorite.findFirst.mockResolvedValue({ id: "row-1" });
    await setRouteFavorite(USER, "/projects/p1", "New name", true);
    expect(mockPrisma.userFavorite.update.mock.calls[0][0].data.label).toBe("New name");
  });

  it("creates a row the first time a URL is starred", async () => {
    mockPrisma.userFavorite.findFirst.mockResolvedValue(null);
    await setRouteFavorite(USER, "/projects/p1", "Hood", true);
    expect(mockPrisma.userFavorite.create.mock.calls[0][0].data.href).toBe("/projects/p1");
  });

  it("stores a detail route by path, so its tab query can't star the same project twice", async () => {
    mockPrisma.userFavorite.findFirst.mockResolvedValue(null);
    await setRouteFavorite(USER, "/projects/p1?tab=progress&task=t9", "Hood", true);
    expect(mockPrisma.userFavorite.findFirst.mock.calls[0][0].where.href).toBe("/projects/p1");
    expect(mockPrisma.userFavorite.create.mock.calls[0][0].data.href).toBe("/projects/p1");
  });

  it("keeps a hub's query — there the filter is what's being pinned", async () => {
    mockPrisma.userFavorite.findFirst.mockResolvedValue(null);
    await setRouteFavorite(USER, "/education?term=25F", "25F courses", true);
    expect(mockPrisma.userFavorite.create.mock.calls[0][0].data.href).toBe("/education?term=25F");
    expect(mockPrisma.userFavorite.updateMany).not.toHaveBeenCalled();
  });

  it("clears rows starred from a tab before hrefs were canonicalized", async () => {
    mockPrisma.userFavorite.findFirst.mockResolvedValue({ id: "row-1" });
    await setRouteFavorite(USER, "/projects/p1", "Hood", false);
    const where = mockPrisma.userFavorite.updateMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { href: { startsWith: "/projects/p1?" } },
      { href: { startsWith: "/projects/p1#" } },
    ]);
    expect(mockPrisma.userFavorite.updateMany.mock.calls[0][0].data.favoritedAt).toBeNull();
  });

  it("reports a project starred from one tab as starred on every tab", async () => {
    mockPrisma.userFavorite.findMany.mockResolvedValueOnce([
      { href: "/projects/p1?tab=progress" },
      { href: "/education?term=25F" },
    ]);
    const hrefs = await favoriteHrefs(USER);
    expect(hrefs.has("/projects/p1")).toBe(true);
    expect(hrefs.has("/education?term=25F")).toBe(true);
  });

  it("lists a project once when old rows starred it under several tabs", async () => {
    rows(
      [],
      [],
      [
        { href: "/projects/p1?tab=progress", label: "Hood Museum AR" },
        { href: "/projects/p1?tab=team", label: "Hood Museum AR" },
        { href: "/projects/p1", label: "Hood Museum AR" },
      ],
    );
    const { favorites } = await listFavoritesAndRecents(USER);
    expect(favorites.map((f) => f.href)).toEqual(["/projects/p1"]);
  });
});

describe("setFavorite", () => {
  it("stamps a time when pinning", async () => {
    await setFavorite(USER, "page-1", true);
    const arg = mockPrisma.userFavorite.upsert.mock.calls[0][0];
    expect(arg.update.favoritedAt).toBeInstanceOf(Date);
    expect(arg.where).toEqual({ userId_pageId: { userId: USER, pageId: "page-1" } });
  });

  it("clears the time when unpinning, rather than deleting the row", async () => {
    // The row also carries visitedAt — dropping it would erase the visit.
    await setFavorite(USER, "page-1", false);
    const arg = mockPrisma.userFavorite.upsert.mock.calls[0][0];
    expect(arg.update.favoritedAt).toBeNull();
    expect(mockPrisma.userFavorite.delete).not.toHaveBeenCalled();
    expect(mockPrisma.userFavorite.deleteMany).not.toHaveBeenCalled();
  });
});

describe("favorites ordering", () => {
  const d = (n: number) => new Date(2_000_000_000_000 + n);
  const pageRow = (id: string, position: number | null, n: number) => ({
    ...page(id),
    position,
    favoritedAt: d(n),
  });

  function ordered(
    pages: ReturnType<typeof pageRow>[],
    routes: { href: string; label: string; position: number | null; favoritedAt: Date }[],
  ) {
    mockPrisma.userFavorite.findMany
      .mockResolvedValueOnce(routes)
      .mockResolvedValueOnce(pages)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
  }

  it("interleaves pages and routes by position", async () => {
    ordered(
      [pageRow("pg-a", 0, 1), pageRow("pg-b", 2, 2)],
      [{ href: "/projects/p1", label: "P", position: 1, favoritedAt: d(3) }],
    );
    const { favorites } = await listFavoritesAndRecents(USER);
    expect(favorites.map((f) => f.id)).toEqual(["pg-a", "/projects/p1", "pg-b"]);
  });

  it("sorts rows without a position after positioned ones, newest first", async () => {
    ordered(
      [pageRow("old", null, 1), pageRow("new", null, 5), pageRow("first", 0, 0)],
      [],
    );
    const { favorites } = await listFavoritesAndRecents(USER);
    expect(favorites.map((f) => f.id)).toEqual(["first", "new", "old"]);
  });

  it("asks the database for position order with nulls last, and does not cap pages at ten", async () => {
    const many = Array.from({ length: 25 }, (_, i) => pageRow(`p${i}`, i, i));
    ordered(many, []);
    const { favorites } = await listFavoritesAndRecents(USER);
    expect(favorites).toHaveLength(25);
    for (const call of mockPrisma.userFavorite.findMany.mock.calls.slice(0, 2)) {
      expect(call[0].orderBy).toEqual([
        { position: { sort: "asc", nulls: "last" } },
        { favoritedAt: "desc" },
      ]);
      expect(call[0].take).toBe(200);
    }
  });
});

describe("favorite positions", () => {
  it("appends a new page favorite after the current maximum", async () => {
    mockPrisma.userFavorite.aggregate.mockResolvedValueOnce({ _max: { position: 4 } });
    await setFavorite(USER, "page-1", true);
    const arg = mockPrisma.userFavorite.upsert.mock.calls[0][0];
    expect(arg.create.position).toBe(5);
    expect(arg.update.position).toBe(5);
  });

  it("starts at zero when the user has no favorites", async () => {
    mockPrisma.userFavorite.aggregate.mockResolvedValueOnce({ _max: { position: null } });
    await setFavorite(USER, "page-1", true);
    expect(mockPrisma.userFavorite.upsert.mock.calls[0][0].create.position).toBe(0);
  });

  it("clears the position when a page is unfavorited", async () => {
    await setFavorite(USER, "page-1", false);
    expect(mockPrisma.userFavorite.aggregate).not.toHaveBeenCalled();
    expect(mockPrisma.userFavorite.upsert.mock.calls[0][0].update.position).toBeNull();
  });

  it("appends a route favorite, including a re-star of an existing row", async () => {
    mockPrisma.userFavorite.aggregate.mockResolvedValueOnce({ _max: { position: 2 } });
    mockPrisma.userFavorite.findFirst.mockResolvedValue({ id: "row-1" });
    await setRouteFavorite(USER, "/projects/p1", "Hood", true);
    expect(mockPrisma.userFavorite.update.mock.calls[0][0].data.position).toBe(3);
  });

  it("sets the position on a newly created route favorite", async () => {
    mockPrisma.userFavorite.aggregate.mockResolvedValueOnce({ _max: { position: 0 } });
    mockPrisma.userFavorite.findFirst.mockResolvedValue(null);
    await setRouteFavorite(USER, "/projects/p1", "Hood", true);
    expect(mockPrisma.userFavorite.create.mock.calls[0][0].data.position).toBe(1);
  });

  it("clears the position when a route is unfavorited, including stale variants", async () => {
    mockPrisma.userFavorite.findFirst.mockResolvedValue({ id: "row-1" });
    await setRouteFavorite(USER, "/projects/p1", "Hood", false);
    expect(mockPrisma.userFavorite.update.mock.calls[0][0].data.position).toBeNull();
    expect(mockPrisma.userFavorite.updateMany.mock.calls[0][0].data.position).toBeNull();
  });
});

describe("reorderFavorites", () => {
  const transaction = (prisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction;

  beforeEach(() => {
    transaction.mockImplementation(async (ops: unknown[]) => Promise.all(ops));
  });

  it("writes 0..n-1 in the given order, only for the caller's favorited rows", async () => {
    mockPrisma.userFavorite.findMany.mockResolvedValueOnce([
      { id: "r1", pageId: "pg-a", href: null },
      { id: "r2", pageId: null, href: "/projects/p1" },
      { id: "r3", pageId: "pg-b", href: null },
    ]);
    await reorderFavorites(USER, ["/projects/p1", "not-mine", "pg-b", "pg-a"]);
    expect(mockPrisma.userFavorite.findMany.mock.calls[0][0].where).toMatchObject({
      userId: USER,
      favoritedAt: { not: null },
    });
    const writes = mockPrisma.userFavorite.updateMany.mock.calls.map((c) => c[0]);
    expect(writes).toEqual([
      { where: { id: "r2", userId: USER }, data: { position: 0 } },
      { where: { id: "r3", userId: USER }, data: { position: 1 } },
      { where: { id: "r1", userId: USER }, data: { position: 2 } },
    ]);
  });

  it("keeps favorites the client did not list after the listed ones", async () => {
    mockPrisma.userFavorite.findMany.mockResolvedValueOnce([
      { id: "r1", pageId: "pg-a", href: null },
      { id: "r2", pageId: "pg-b", href: null },
    ]);
    await reorderFavorites(USER, ["pg-b"]);
    const writes = mockPrisma.userFavorite.updateMany.mock.calls.map((c) => [c[0].where.id, c[0].data.position]);
    expect(writes).toEqual([["r2", 0], ["r1", 1]]);
  });

  it("ignores duplicate ids and writes nothing when none match", async () => {
    mockPrisma.userFavorite.findMany.mockResolvedValue([{ id: "r1", pageId: "pg-a", href: null }]);
    await reorderFavorites(USER, ["pg-a", "pg-a"]);
    expect(mockPrisma.userFavorite.updateMany).toHaveBeenCalledTimes(1);
    mockPrisma.userFavorite.updateMany.mockClear();
    transaction.mockClear();
    await reorderFavorites(USER, ["zzz"]);
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe("starTargetForUrl", () => {
  it.each([
    ["/documents/d1", "d1"],
    ["/documents/d1?x=1#h", "d1"],
    ["/forms/edit/f1", "f1"],
    ["/whiteboard/w1", "w1"],
  ])("treats %s as page %s", (url, pageId) => {
    expect(starTargetForUrl(url)).toEqual({ kind: "page", pageId });
  });

  it.each(["/projects/p1", "/forms/f1", "/documents", "/documents/a/b", "/education?term=25F"])(
    "treats %s as a route",
    (url) => {
      expect(starTargetForUrl(url)).toEqual({ kind: "route", href: url });
    },
  );
});

describe("the shell's cached favorites", () => {
  const transaction = (prisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction;

  it.each([true, false])("starring a page (favorited=%s) clears the user's cached list", async (on) => {
    mockPrisma.userFavorite.aggregate.mockResolvedValueOnce({ _max: { position: 0 } });
    await setFavorite(USER, "page-1", on);
    expect(invalidateLayoutCache).toHaveBeenCalledExactlyOnceWith("favorites", [USER]);
  });

  it("starring an existing route row clears the user's cached list", async () => {
    mockPrisma.userFavorite.aggregate.mockResolvedValueOnce({ _max: { position: 0 } });
    mockPrisma.userFavorite.findFirst.mockResolvedValue({ id: "row-1" });
    await setRouteFavorite(USER, "/projects/p1", "Hood", true);
    expect(invalidateLayoutCache).toHaveBeenCalledExactlyOnceWith("favorites", [USER]);
  });

  it("starring a new route clears the user's cached list", async () => {
    mockPrisma.userFavorite.aggregate.mockResolvedValueOnce({ _max: { position: 0 } });
    mockPrisma.userFavorite.findFirst.mockResolvedValue(null);
    await setRouteFavorite(USER, "/projects/p1", "Hood", true);
    expect(invalidateLayoutCache).toHaveBeenCalledExactlyOnceWith("favorites", [USER]);
  });

  it("reordering clears the user's cached list", async () => {
    transaction.mockImplementation(async (ops: unknown[]) => Promise.all(ops));
    mockPrisma.userFavorite.findMany.mockResolvedValueOnce([{ id: "r1", pageId: "pg-a", href: null }]);
    await reorderFavorites(USER, ["pg-a"]);
    expect(invalidateLayoutCache).toHaveBeenCalledExactlyOnceWith("favorites", [USER]);
  });

  it("a reorder that matches none of the user's favorites writes and clears nothing", async () => {
    mockPrisma.userFavorite.findMany.mockResolvedValueOnce([]);
    await reorderFavorites(USER, ["not-mine"]);
    expect(invalidateLayoutCache).not.toHaveBeenCalled();
  });

  it("reading the list clears nothing", async () => {
    rows([], []);
    await listFavoritesAndRecents(USER);
    expect(invalidateLayoutCache).not.toHaveBeenCalled();
  });
});

describe("favoritePageWorkspaces", () => {
  it("says which workspaces the favorited pages live in", async () => {
    mockPrisma.userFavorite.findMany.mockResolvedValue([{ pageId: "a" }, { pageId: "b" }, { pageId: "c" }, { pageId: "d" }]);
    mockPrisma.page.findMany.mockResolvedValue([
      { workspaceType: "Member", workspaceId: USER },
      { workspaceType: "Project", workspaceId: "p1" },
      { workspaceType: "Project", workspaceId: "p1" },
      { workspaceType: "EducationOffering", workspaceId: "o1" },
    ]);
    expect(await favoritePageWorkspaces(USER)).toEqual({
      member: true,
      lab: false,
      core: false,
      projects: new Set(["p1"]),
      offerings: new Set(["o1"]),
    });
    expect(mockPrisma.page.findMany.mock.calls.at(-1)![0].where).toEqual({ id: { in: ["a", "b", "c", "d"] } });
  });

  it("flags a favorite that lives in Core apart from Lab", async () => {
    mockPrisma.userFavorite.findMany.mockResolvedValue([{ pageId: "a" }, { pageId: "b" }]);
    mockPrisma.page.findMany.mockResolvedValue([
      { workspaceType: "Core", workspaceId: null },
      { workspaceType: "Lab", workspaceId: null },
    ]);
    expect(await favoritePageWorkspaces(USER)).toMatchObject({ core: true, lab: true });
    mockPrisma.page.findMany.mockResolvedValue([{ workspaceType: "Core", workspaceId: null }]);
    expect(await favoritePageWorkspaces(USER)).toMatchObject({ core: true, lab: false });
  });

  it("asks nothing about pages when there are no favorites", async () => {
    mockPrisma.userFavorite.findMany.mockResolvedValue([]);
    mockPrisma.page.findMany.mockClear();
    expect(await favoritePageWorkspaces(USER)).toEqual({ member: false, lab: false, core: false, projects: new Set(), offerings: new Set() });
    expect(mockPrisma.page.findMany).not.toHaveBeenCalled();
  });
});
