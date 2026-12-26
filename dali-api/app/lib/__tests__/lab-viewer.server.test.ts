import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  isPartnerAccount: vi.fn(),
  getUserRoles: vi.fn(),
  isFeatureEnabled: vi.fn(),
}));

vi.mock("~/lib/auth", async () => {
  const { redirect } = await import("react-router");
  return {
    requireAuth: mocks.requireAuth,
    redirectPartnerToPortal: async (auth: unknown) =>
      (await mocks.isPartnerAccount(auth)) ? redirect("/partner") : null,
  };
});
vi.mock("~/lib/roles", () => ({ getUserRoles: mocks.getUserRoles }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: mocks.isFeatureEnabled }));

import { requireLabViewer, labMemberOrCore } from "../lab-viewer.server";

const user = { sub: "u1", email: "ada@example.edu", firstName: "Ada", lastName: "L" };
const req = new Request("http://localhost/community/gallery?x=1");
const roles = (over: Record<string, boolean> = {}) => ({
  isLabMember: true,
  isCore: false,
  hasAlumniView: false,
  ...over,
});

async function thrown(p: Promise<unknown>): Promise<Response> {
  try {
    await p;
  } catch (e) {
    return e as Response;
  }
  throw new Error("did not throw");
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireAuth.mockResolvedValue({ ok: true, user });
  mocks.isPartnerAccount.mockResolvedValue(false);
  mocks.getUserRoles.mockResolvedValue(roles());
  mocks.isFeatureEnabled.mockResolvedValue(true);
});

describe("requireLabViewer", () => {
  it("sends a signed-out visitor to login with next", async () => {
    mocks.requireAuth.mockResolvedValue({ ok: false });
    const res = await thrown(requireLabViewer(req));
    expect(res.status).toBe(302);
    const location = res.headers.get("Location") ?? "";
    expect(location).toContain("/login");
    expect(decodeURIComponent(location)).toContain("/community/gallery?x=1");
  });

  it("asks requireAuth to refuse impersonated writes by default", async () => {
    await requireLabViewer(req);
    expect(mocks.requireAuth).toHaveBeenCalledWith(req, { allowImpersonatedWrite: undefined });
  });

  it("passes allowImpersonatedWrite through to requireAuth", async () => {
    await requireLabViewer(req, { allowImpersonatedWrite: true });
    expect(mocks.requireAuth).toHaveBeenCalledWith(req, { allowImpersonatedWrite: true });
  });

  it("sends a partner contact straight to /partner, not /portal", async () => {
    mocks.isPartnerAccount.mockResolvedValue(true);
    mocks.getUserRoles.mockResolvedValue(roles({ isLabMember: false }));
    const res = await thrown(requireLabViewer(req));
    expect(res.headers.get("Location")).toBe("/partner");
  });

  it("still sends a partner to /partner when the roles read fails", async () => {
    mocks.isPartnerAccount.mockResolvedValue(true);
    mocks.getUserRoles.mockRejectedValue(new Error("db down"));
    const res = await thrown(requireLabViewer(req));
    expect(res.headers.get("Location")).toBe("/partner");
  });

  it("surfaces a roles read failure for anyone who isn't a partner", async () => {
    mocks.getUserRoles.mockRejectedValue(new Error("db down"));
    await expect(requireLabViewer(req)).rejects.toThrow("db down");
  });

  it("sends an applicant or external instructor without a member row to /portal", async () => {
    mocks.getUserRoles.mockResolvedValue(roles({ isLabMember: false, isCore: true }));
    const res = await thrown(requireLabViewer(req, { allow: labMemberOrCore, flag: "project-overview" }));
    expect(res.headers.get("Location")).toBe("/portal");
    expect(mocks.isFeatureEnabled).not.toHaveBeenCalled();
  });

  it("starts the roles read before the partner check resolves", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    mocks.isPartnerAccount.mockImplementation(async () => {
      await gate;
      return false;
    });
    const pending = requireLabViewer(req);
    await new Promise((r) => setTimeout(r, 0));
    expect(mocks.getUserRoles).toHaveBeenCalledWith("u1", req);
    release();
    await pending;
  });

  it("lets a current member through with auth, user, userId and roles", async () => {
    const out = await requireLabViewer(req, { flag: "project-overview" });
    expect(out.userId).toBe("u1");
    expect(out.user).toBe(user);
    expect(out.roles.isLabMember).toBe(true);
    expect(mocks.getUserRoles).toHaveBeenCalledWith("u1", req);
    expect(mocks.isFeatureEnabled).toHaveBeenCalledWith("project-overview", "u1", out.roles, req);
  });

  it("lets alumni with a member row through", async () => {
    mocks.getUserRoles.mockResolvedValue(roles({ hasAlumniView: true }));
    const out = await requireLabViewer(req, { flag: "project-overview", allow: labMemberOrCore });
    expect(out.userId).toBe("u1");
  });

  it("404s a member when the flag is off", async () => {
    mocks.isFeatureEnabled.mockResolvedValue(false);
    const res = await thrown(requireLabViewer(req, { flag: "project-overview" }));
    expect(res.status).toBe(404);
  });

  it("skips the flag check when no flag is given", async () => {
    await requireLabViewer(req);
    expect(mocks.isFeatureEnabled).not.toHaveBeenCalled();
  });

  it("404s when allow rejects, before checking the flag", async () => {
    const res = await thrown(requireLabViewer(req, { flag: "project-overview", allow: (r) => r.isCore }));
    expect(res.status).toBe(404);
    expect(mocks.isFeatureEnabled).not.toHaveBeenCalled();
  });

  it("allows Core through allow, and sends a non-Core member home with denied home", async () => {
    mocks.getUserRoles.mockResolvedValue(roles({ isCore: true }));
    await expect(
      requireLabViewer(req, { allow: (r) => r.isCore, denied: "home" }),
    ).resolves.toBeTruthy();
    mocks.getUserRoles.mockResolvedValue(roles());
    const res = await thrown(requireLabViewer(req, { allow: (r) => r.isCore, denied: "home" }));
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
  });

  it("uses the identity requireAuth resolves, so an impersonating admin gets the target's result", async () => {
    mocks.requireAuth.mockResolvedValue({ ok: true, user: { ...user, sub: "target" } });
    const out = await requireLabViewer(req);
    expect(out.userId).toBe("target");
    expect(mocks.getUserRoles).toHaveBeenCalledWith("target", req);
  });
});
