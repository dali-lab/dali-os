import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireMemberSession: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccessBulk: vi.fn(), PAGE_ACCESS_SELECT: { id: true } }));
vi.mock("~/lib/doc-search.server", () => ({ searchPageContent: vi.fn() }));

import { requireMemberSession } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { searchPageContent } from "~/lib/doc-search.server";
import { loader } from "~/routes/api.drive.search";

const findMany = (prisma as unknown as { page: { findMany: ReturnType<typeof vi.fn> } }).page.findMany;

const get = (query = "?q=handbook") =>
  loader({ request: new Request(`http://localhost/api/drive/search${query}`) } as never) as Promise<Response>;

const hit = (pageId: string) => ({ pageId, title: pageId, iconEmoji: null, kind: "FreeForm", snippet: `about ${pageId}`, fuzzy: false });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(searchPageContent).mockResolvedValue([hit("a"), hit("b")]);
  findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
  vi.mocked(getPageAccessBulk).mockResolvedValue(
    new Map([
      ["a", { canView: true }],
      ["b", { canView: false }],
    ]) as never,
  );
});

describe("GET /api/drive/search", () => {
  it("returns body matches the viewer can open, with their snippets", async () => {
    expect(await (await get()).json()).toEqual({ hits: [{ id: "a", snippet: "about a" }] });
    expect(vi.mocked(getPageAccessBulk).mock.calls[0][0]).toBe("u1");
  });

  it("never returns a snippet from a page the viewer cannot open", async () => {
    const body = JSON.stringify(await (await get()).json());
    expect(body).not.toContain("about b");
  });

  it("skips the index for a query shorter than two characters", async () => {
    expect(await (await get("?q=a")).json()).toEqual({ hits: [] });
    expect(await (await get("")).json()).toEqual({ hits: [] });
    expect(searchPageContent).not.toHaveBeenCalled();
  });

  it("returns nothing when the index finds nothing", async () => {
    vi.mocked(searchPageContent).mockResolvedValue([]);
    expect(await (await get()).json()).toEqual({ hits: [] });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("asks for live pages only", async () => {
    await get();
    expect(findMany.mock.calls[0][0].where).toMatchObject({ archivedAt: null });
  });

  it("passes the auth failure through", async () => {
    const denied = new Response("no", { status: 401 });
    vi.mocked(requireMemberSession).mockResolvedValue({ ok: false, response: denied } as never);
    expect(await get()).toBe(denied);
  });
});
