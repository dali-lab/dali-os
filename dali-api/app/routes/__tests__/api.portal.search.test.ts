import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/portal-search.server", () => ({ runPortalSearch: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { runPortalSearch } from "~/lib/portal-search.server";
import { loader } from "../api.portal.search";

const call = (url: string) =>
  loader({ request: new Request(url), params: {}, context: {} } as unknown as Parameters<typeof loader>[0]);

beforeEach(() => vi.resetAllMocks());

describe("GET /api/portal/search", () => {
  it("rejects a signed-out request without searching", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    const res = await call("https://os.example/api/portal/search?q=fall");
    expect(res.status).toBe(401);
    expect(runPortalSearch).not.toHaveBeenCalled();
  });

  it("searches as the signed-in user", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", type: "dartmouth" } } as never);
    const results = [{ type: "education", id: "o1", title: "Intro", url: "/portal/education/o1" }];
    vi.mocked(runPortalSearch).mockResolvedValue(results as never);
    const res = await call("https://os.example/api/portal/search?q=intro");
    expect(runPortalSearch).toHaveBeenCalledWith({ userId: "u1", q: "intro" });
    expect(await res.json()).toEqual({ results });
  });

  it("treats a missing query as empty", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", type: "dartmouth" } } as never);
    vi.mocked(runPortalSearch).mockResolvedValue([]);
    await call("https://os.example/api/portal/search");
    expect(runPortalSearch).toHaveBeenCalledWith({ userId: "u1", q: "" });
  });
});
