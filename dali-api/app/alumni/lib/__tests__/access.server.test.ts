import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302, headers: { Location: "/login" } })) }));

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { gateAlumniOutreach, gateResponse } from "../access.server";

const req = new Request("https://os.test/core/alumni");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: false } as never);
});

describe("gateAlumniOutreach", () => {
  it("lets Core in", async () => {
    expect(await gateAlumniOutreach(req)).toEqual({ ok: true, userId: "u1", isAdmin: false });
  });

  it("sends a signed-out visitor to login", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect(await gateAlumniOutreach(req)).toEqual({ ok: false, kind: "login" });
  });

  it("refuses a member who is not Core", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as never);
    expect(await gateAlumniOutreach(req)).toEqual({ ok: false, kind: "forbidden" });
  });
});

describe("gateResponse", () => {
  it("sends the signed-out to login and everyone else home", () => {
    expect(gateResponse(req, { ok: false, kind: "login" }).headers.get("Location")).toBe("/login");
    expect(gateResponse(req, { ok: false, kind: "forbidden" }).headers.get("Location")).toBe("/");
  });
});
