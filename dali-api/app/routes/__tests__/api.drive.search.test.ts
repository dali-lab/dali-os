import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccessBulk: vi.fn(), PAGE_ACCESS_SELECT: { id: true } }));
vi.mock("~/lib/doc-search.server", () => ({ searchPageContent: vi.fn() }));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/drive/lib/drive-search.server", () => ({ searchDriveTitles: vi.fn(), driveScopeIdsFor: vi.fn() }));

import { requireLabMemberSession } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { searchPageContent } from "~/lib/doc-search.server";
import { resolveTermFilter } from "~/lib/terms";
import { driveScopeIdsFor, searchDriveTitles } from "~/drive/lib/drive-search.server";
import { loader } from "~/routes/api.drive.search";

const findMany = (prisma as unknown as { page: { findMany: ReturnType<typeof vi.fn> } }).page.findMany;

const get = (query = "?q=handbook") =>
  loader({ request: new Request(`http://localhost/api/drive/search${query}`) } as never) as Promise<Response>;

const hit = (pageId: string) => ({ pageId, title: pageId, iconEmoji: null, kind: "FreeForm", snippet: `about ${pageId}`, fuzzy: false });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(resolveTermFilter).mockResolvedValue({ isAll: false, termId: "t1" } as never);
  vi.mocked(searchPageContent).mockResolvedValue([hit("a"), hit("b")]);
  vi.mocked(searchDriveTitles).mockResolvedValue([]);
  findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
  vi.mocked(getPageAccessBulk).mockResolvedValue(
    new Map([
      ["a", { canView: true }],
      ["b", { canView: false }],
    ]) as never,
  );
  vi.mocked(driveScopeIdsFor).mockImplementation(async (_u, items) => new Map(items.map((i) => [i.id, "lab"])));
});

describe("GET /api/drive/search", () => {
  it("returns body matches the viewer can open, with their snippets and drive", async () => {
    expect(await (await get()).json()).toEqual({ hits: [{ id: "a", snippet: "about a", scopeId: "lab" }], titles: [] });
    expect(vi.mocked(getPageAccessBulk).mock.calls[0][0]).toBe("u1");
  });

  it("never returns a snippet from a page the viewer cannot open", async () => {
    const body = JSON.stringify(await (await get()).json());
    expect(body).not.toContain("about b");
  });

  it("also returns title matches from drives that may not be loaded, once each", async () => {
    vi.mocked(searchDriveTitles).mockResolvedValue([
      { id: "a", scopeId: "lab" },
      { id: "t1", scopeId: "projects-all" },
      { id: "t2", scopeId: "education" },
    ]);
    const body = await (await get()).json();
    expect(body.hits.map((h: { id: string }) => h.id)).toEqual(["a"]);
    expect(body.titles).toEqual([
      { id: "t1", scopeId: "projects-all" },
      { id: "t2", scopeId: "education" },
    ]);
  });

  it("searches titles as the viewer, in the selected term", async () => {
    await get("?q=handbook");
    expect(searchDriveTitles).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", q: "handbook", termId: "t1", limit: 30 }));
    vi.mocked(resolveTermFilter).mockResolvedValue({ isAll: true, termId: "ignored" } as never);
    await get("?q=handbook&term=all");
    expect(vi.mocked(searchDriveTitles).mock.calls[1][0].termId).toBeNull();
  });

  it("skips the index for a query shorter than two characters", async () => {
    expect(await (await get("?q=a")).json()).toEqual({ hits: [], titles: [] });
    expect(await (await get("")).json()).toEqual({ hits: [], titles: [] });
    expect(searchPageContent).not.toHaveBeenCalled();
    expect(searchDriveTitles).not.toHaveBeenCalled();
  });

  it("returns only titles when the index finds nothing", async () => {
    vi.mocked(searchPageContent).mockResolvedValue([]);
    vi.mocked(searchDriveTitles).mockResolvedValue([{ id: "t1", scopeId: "lab" }]);
    expect(await (await get()).json()).toEqual({ hits: [], titles: [{ id: "t1", scopeId: "lab" }] });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("asks for live pages only", async () => {
    await get();
    expect(findMany.mock.calls[0][0].where).toMatchObject({ archivedAt: null });
  });

  it("passes the auth failure through", async () => {
    const denied = new Response("no", { status: 401 });
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: denied } as never);
    expect(await get()).toBe(denied);
  });
});
