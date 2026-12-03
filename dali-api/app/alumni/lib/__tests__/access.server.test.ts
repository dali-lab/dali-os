import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302, headers: { Location: "/login" } })) }));

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { gateAlumniOutreach, gateResponse } from "../access.server";

const req = new Request("https://os.test/core/alumni");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: false } as never);
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
});

describe("gateAlumniOutreach", () => {
  it("lets Core in when the flag is on", async () => {
    expect(await gateAlumniOutreach(req)).toEqual({ ok: true, userId: "u1", isAdmin: false });
    expect(isFeatureEnabled).toHaveBeenCalledWith("alumni-outreach", "u1", expect.anything(), req);
  });

  it("sends a signed-out visitor to login", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect(await gateAlumniOutreach(req)).toEqual({ ok: false, kind: "login" });
  });

  it("refuses a member who is not Core, without reading the flag", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as never);
    expect(await gateAlumniOutreach(req)).toEqual({ ok: false, kind: "forbidden" });
    expect(isFeatureEnabled).not.toHaveBeenCalled();
  });

  it("refuses Core while the flag is off", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    expect(await gateAlumniOutreach(req)).toEqual({ ok: false, kind: "forbidden" });
  });
});

describe("gateResponse", () => {
  it("sends the signed-out to login and everyone else home", () => {
    expect(gateResponse(req, { ok: false, kind: "login" }).headers.get("Location")).toBe("/login");
    expect(gateResponse(req, { ok: false, kind: "forbidden" }).headers.get("Location")).toBe("/");
  });
});
