import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { docTag: { findMany: vi.fn() } },
}));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: () => new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
}));
vi.mock("~/lib/cors", () => ({
  handlePreflight: () => null,
  withCors: (_r: Request, res: Response) => res,
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/drive/lib/doc-tags.server", () => ({ createDocTag: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { createDocTag } from "~/drive/lib/doc-tags.server";
import { loader, action } from "../api.doctags";

const m = prisma as any;
const SELECT = { id: true, label: true, slug: true, color: true };

function post(body: unknown, method = "POST") {
  return action({
    request: new Request("http://localhost/api/doctags", {
      method,
      headers: { "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body),
    }),
    params: {},
    context: {},
  } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
});

describe("GET /api/doctags", () => {
  const run = () => loader({ request: new Request("http://localhost/api/doctags"), params: {}, context: {} } as never) as Promise<Response>;

  it("requires authentication", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response("no", { status: 401 }) } as never);
    expect((await run()).status).toBe(401);
    expect(m.docTag.findMany).not.toHaveBeenCalled();
  });

  it("lists active tags alphabetically for any signed-in user, without Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    m.docTag.findMany.mockResolvedValue([{ id: "t1", label: "Design", slug: "design", color: null }]);
    expect(await (await run()).json()).toEqual([{ id: "t1", label: "Design", slug: "design", color: null }]);
    expect(m.docTag.findMany).toHaveBeenCalledWith({
      where: { archivedAt: null },
      orderBy: { label: "asc" },
      select: SELECT,
    });
  });
});

describe("POST /api/doctags", () => {
  it("requires authentication", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response("no", { status: 401 }) } as never);
    expect((await post({ label: "UI" })).status).toBe(401);
  });

  it("is Core only", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await post({ label: "UI" })).status).toBe(403);
    expect(createDocTag).not.toHaveBeenCalled();
  });

  it("rejects other methods with 405", async () => {
    expect((await post(null, "GET")).status).toBe(405);
  });

  it.each([{ label: "" }, { label: "   " }, { label: "x".repeat(41) }, {}])("rejects an invalid body %j", async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(createDocTag).not.toHaveBeenCalled();
  });

  it("creates a tag through the owner and returns 201", async () => {
    const tag = { id: "t1", label: "UI/UX", slug: "ui-ux", color: "teal" };
    vi.mocked(createDocTag).mockResolvedValue({ ok: true, tag, revived: false });
    const res = await post({ label: "  UI/UX  ", color: "teal" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual(tag);
    expect(createDocTag).toHaveBeenCalledWith({
      label: "UI/UX",
      color: "teal",
      actorId: "u1",
      request: expect.any(Request),
    });
  });

  it("passes an undefined colour when none is given", async () => {
    vi.mocked(createDocTag).mockResolvedValue({ ok: true, tag: { id: "t2", label: "!!!", slug: "tag", color: null }, revived: false });
    await post({ label: "!!!" });
    expect(createDocTag).toHaveBeenCalledWith(expect.objectContaining({ label: "!!!", color: undefined }));
  });

  it("409s when the owner reports the tag exists", async () => {
    vi.mocked(createDocTag).mockResolvedValue({ ok: false, reason: "exists" });
    const res = await post({ label: "Design" });
    expect(res.status).toBe(409);
  });

  it("returns 200 with the tag when the owner revived an archived one", async () => {
    const tag = { id: "t1", label: "Design", slug: "design", color: "red" };
    vi.mocked(createDocTag).mockResolvedValue({ ok: true, tag, revived: true });
    const res = await post({ label: "Design" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(tag);
  });
});
