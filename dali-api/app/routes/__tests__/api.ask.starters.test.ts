import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  getUserRoles: vi.fn(),
  isFeatureEnabled: vi.fn(),
  findUser: vi.fn(),
  buildStarterIndex: vi.fn(),
}));

vi.mock("~/lib/auth", () => ({ requireAuth: h.requireAuth }));
vi.mock("~/lib/roles", () => ({ getUserRoles: h.getUserRoles }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: h.isFeatureEnabled }));
vi.mock("~/lib/db.server", () => ({ prisma: { user: { findUnique: h.findUser } } }));
vi.mock("~/ask/starters.server", () => ({ buildStarterIndex: h.buildStarterIndex }));

import { loader } from "../api.ask.starters";

const call = () =>
  loader({ request: new Request("http://x/api/ask/starters") } as Parameters<typeof loader>[0]) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  h.requireAuth.mockResolvedValue({ ok: true, user: { sub: "u1" } });
  h.getUserRoles.mockResolvedValue({ isLabMemberOrAlum: true });
  h.isFeatureEnabled.mockResolvedValue(true);
  h.findUser.mockResolvedValue({ createdAt: new Date("2026-11-30T00:00:00Z") });
  h.buildStarterIndex.mockResolvedValue({ audience: "new", articles: [], docs: [] });
});

describe("GET /api/ask/starters", () => {
  it("returns the auth failure as is", async () => {
    const denied = new Response(null, { status: 401 });
    h.requireAuth.mockResolvedValue({ ok: false, response: denied });
    expect(await call()).toBe(denied);
  });

  it("is closed to non-members and while the ask-dali flag is off", async () => {
    h.getUserRoles.mockResolvedValue({ isLabMemberOrAlum: false });
    expect((await call()).status).toBe(403);
    h.getUserRoles.mockResolvedValue({ isLabMemberOrAlum: true });
    h.isFeatureEnabled.mockResolvedValue(false);
    expect((await call()).status).toBe(403);
    expect(h.buildStarterIndex).not.toHaveBeenCalled();
  });

  it("builds the index for the viewer and keeps it out of shared caches", async () => {
    const res = await call();
    expect(await res.json()).toEqual({ audience: "new", articles: [], docs: [] });
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(h.buildStarterIndex).toHaveBeenCalledWith(
      { userId: "u1", roles: { isLabMemberOrAlum: true }, request: expect.any(Request) },
      new Date("2026-11-30T00:00:00Z"),
    );
  });
});
