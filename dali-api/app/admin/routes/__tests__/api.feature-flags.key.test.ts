import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/feature-flags", async (orig) => ({
  ...(await orig<typeof import("~/lib/feature-flags")>()),
  isFeatureFlagKey: (k: string) => k === "known",
}));
vi.mock("~/lib/feature-flags.server", () => ({ updateFlag: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { updateFlag } from "~/lib/feature-flags.server";
import { action } from "../api.feature-flags.$key";

const body = { enabled: true, everyone: false, roles: ["isCore"], userIds: ["u1"], note: null, variant: null };
const call = (key: string, over: { method?: string; body?: unknown } = {}) =>
  action({
    request: new Request("http://x/api/feature-flags/" + key, {
      method: over.method ?? "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(over.body ?? body),
    }),
    params: { key },
    context: {},
  } as never);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "core-1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(updateFlag).mockResolvedValue(undefined);
});

describe("PATCH /api/feature-flags/:key", () => {
  it("saves the flag as the signed-in Core member, handing over the request", async () => {
    const res = await call("known");
    expect(res.status).toBe(200);
    expect(updateFlag).toHaveBeenCalledWith("known", body, { userId: "core-1", request: expect.any(Request) });
  });

  it("refuses anyone who is not Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await call("known")).status).toBe(403);
    expect(updateFlag).not.toHaveBeenCalled();
  });

  it("404s an unknown flag and 405s other methods without saving", async () => {
    expect((await call("ghost")).status).toBe(404);
    expect((await call("known", { method: "PUT" })).status).toBe(405);
    expect(updateFlag).not.toHaveBeenCalled();
  });

  it("returns the failure as a 400 when the save is rejected", async () => {
    vi.mocked(updateFlag).mockRejectedValue(new Error("Unknown variant"));
    const res = await call("known");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unknown variant" });
  });
});
