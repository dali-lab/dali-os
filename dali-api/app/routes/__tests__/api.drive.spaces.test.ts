import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/cors", () => ({ withCors: (_r: unknown, res: unknown) => res, handlePreflight: () => null }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/drive/lib/space-data.server", () => ({ loadPastSpaces: vi.fn(), loadSpaceFacts: vi.fn() }));
vi.mock("~/drive/lib/home-data.server", () => ({ loadHome: vi.fn(), searchHome: vi.fn() }));
vi.mock("~/drive/lib/drive-items.server", () => ({
  copyItem: vi.fn(),
  failureResponse: (f: { error: string; status: number }) => Response.json({ error: f.error }, { status: f.status }),
}));

import { requireLabMemberSession } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { loadPastSpaces, loadSpaceFacts } from "~/drive/lib/space-data.server";
import { loadHome, searchHome } from "~/drive/lib/home-data.server";
import { copyItem } from "~/drive/lib/drive-items.server";
import { loader as pastLoader } from "~/routes/api.drive.past";
import { loader as spaceLoader } from "~/routes/api.drive.space";
import { loader as homeLoader } from "~/routes/api.drive.home";
import { loader as searchLoader } from "~/routes/api.drive.home-search";
import { action as copyAction } from "~/routes/api.drive.copy";

const get = (loader: (a: never) => unknown, path: string) => loader({ request: new Request(`http://x.test${path}`) } as never) as Promise<Response>;
const post = (body: unknown) =>
  copyAction({
    request: new Request("http://x.test/api/drive/copy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as never);
});

describe("every Drive spaces route", () => {
  it("answers a signed-out request with the session's refusal", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    for (const res of [await get(pastLoader, "/"), await get(homeLoader, "/"), await get(spaceLoader, "/?kind=core"), await get(searchLoader, "/?q=abc"), await post({})]) {
      expect(res.status).toBe(401);
    }
  });
});

describe("GET /api/drive/past", () => {
  it("returns the viewer's past spaces for their role", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true } as never);
    vi.mocked(loadPastSpaces).mockResolvedValue([{ id: "p1" }] as never);
    expect(await (await get(pastLoader, "/")).json()).toEqual({ spaces: [{ id: "p1" }] });
    expect(loadPastSpaces).toHaveBeenCalledWith({ userId: "u1", isCore: true });
  });
});

describe("GET /api/drive/home", () => {
  it("returns Home for the signed-in viewer only", async () => {
    vi.mocked(loadHome).mockResolvedValue({ meetings: [], recents: [], starred: [] });
    const res = await get(homeLoader, "/?userId=someone-else");
    expect(vi.mocked(loadHome).mock.calls[0][0]).toBe("u1");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });
});

describe("GET /api/drive/home-search", () => {
  it("does not search for a query shorter than two characters", async () => {
    expect(await (await get(searchLoader, "/?q=a")).json()).toEqual({ rows: [] });
    expect(searchHome).not.toHaveBeenCalled();
  });

  it("passes the filters through, and ignores values it does not know", async () => {
    vi.mocked(searchHome).mockResolvedValue([]);
    await get(searchLoader, "/?q=plan&type=file&space=p1&owner=me&modified=week");
    expect(vi.mocked(searchHome).mock.calls[0][0]).toMatchObject({ userId: "u1", q: "plan", filters: { type: "file", space: "p1", owner: "me", modified: "week" } });
    await get(searchLoader, "/?q=plan&type=bogus&modified=decade");
    expect(vi.mocked(searchHome).mock.calls[1][0].filters).toEqual({ type: "all", space: "all", owner: "all", modified: "any" });
  });

  it("lists by filter alone, dropping a query too short to search", async () => {
    vi.mocked(searchHome).mockResolvedValue([]);
    await get(searchLoader, "/?owner=u9");
    await get(searchLoader, "/?q=a&type=slides");
    expect(vi.mocked(searchHome).mock.calls.map(([c]) => [c.q, c.filters.owner, c.filters.type])).toEqual([["", "u9", "all"], ["", "all", "slides"]]);
    await get(searchLoader, "/?type=bogus&modified=decade");
    expect(searchHome).toHaveBeenCalledTimes(2);
  });

  it("passes a person's id through as the owner", async () => {
    vi.mocked(searchHome).mockResolvedValue([]);
    await get(searchLoader, "/?q=plan&owner=u9");
    expect(vi.mocked(searchHome).mock.calls[0][0].filters.owner).toBe("u9");
  });
});

describe("GET /api/drive/space", () => {
  it("rejects an unknown kind", async () => {
    expect((await get(spaceLoader, "/?kind=lab")).status).toBe(400);
  });

  it("hides the Core space from anyone but Core and Admin", async () => {
    expect((await get(spaceLoader, "/?kind=core")).status).toBe(404);
    expect(loadSpaceFacts).not.toHaveBeenCalled();
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true } as never);
    vi.mocked(loadSpaceFacts).mockResolvedValue({ kind: "core" } as never);
    expect((await get(spaceLoader, "/?kind=core")).status).toBe(200);
  });

  it("returns a project's facts, or 404 when it does not exist", async () => {
    vi.mocked(loadSpaceFacts).mockResolvedValue({ kind: "project", name: "X" } as never);
    expect(await (await get(spaceLoader, "/?kind=project&id=p1")).json()).toEqual({ kind: "project", name: "X" });
    expect(loadSpaceFacts).toHaveBeenCalledWith("project", "p1");
    vi.mocked(loadSpaceFacts).mockResolvedValue(null);
    expect((await get(spaceLoader, "/?kind=course&id=gone")).status).toBe(404);
  });
});

describe("POST /api/drive/copy", () => {
  it("copies for the signed-in viewer and returns what was made", async () => {
    vi.mocked(copyItem).mockResolvedValue({ ok: true, id: "n1", title: "Plan", to: {}, pages: 1, files: 0, skipped: 0 } as never);
    const res = await post({ item: { type: "page", id: "d1" }, target: { folderId: "f1" } });
    expect(await res.json()).toMatchObject({ ok: true, id: "n1" });
    expect(vi.mocked(copyItem).mock.calls[0][0]).toMatchObject({ userId: "u1", item: { type: "page", id: "d1" }, target: { folderId: "f1" } });
  });

  it("passes the service's refusal through with its status", async () => {
    vi.mocked(copyItem).mockResolvedValue({ ok: false, status: 403, error: "You can't add to that drive" });
    const res = await post({ item: { type: "file", id: "x" }, target: { folderId: null, drive: { workspaceType: "Project", workspaceId: "p" } } });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "You can't add to that drive" });
  });

  it("rejects forms and a malformed body before touching anything", async () => {
    expect((await post({ item: { type: "form", id: "x" }, target: { folderId: null } })).status).toBe(400);
    expect((await post({})).status).toBe(400);
    expect(copyItem).not.toHaveBeenCalled();
  });

  it("refuses other methods", async () => {
    const res = (await copyAction({ request: new Request("http://x.test/api/drive/copy", { method: "GET" }) } as never)) as Response;
    expect(res.status).toBe(405);
  });
});
