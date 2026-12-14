import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, flyMock } = vi.hoisted(() => {
  class FlyApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  }
  return {
    prismaMock: {
      project: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), update: vi.fn() },
      infraFlyOrgToken: { findUnique: vi.fn(), upsert: vi.fn() },
    },
    flyMock: { listApps: vi.fn(), FlyApiError },
  };
});

vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => new Response(null, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/jobs/infra-snapshot.server", () => ({ refreshProjectInfra: vi.fn() }));
vi.mock("~/lib/infra/crypto.server", () => ({
  encryptSecret: (s: string) => `enc:${s.length}`,
  infraCryptoConfigured: vi.fn(),
}));
vi.mock("~/lib/infra/fly.server", () => flyMock);

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { logAuditEvent } from "~/lib/audit";
import { refreshProjectInfra } from "~/jobs/infra-snapshot.server";
import { infraCryptoConfigured } from "~/lib/infra/crypto.server";
import { action } from "~/admin/routes/api.infra.fly-org";

const TOKEN = "FlyV1 fm2_secret";

function call(body: Record<string, unknown>) {
  const request = new Request("http://x/api/infra/fly-org", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return action({ request, params: {}, context: {} } as never) as Promise<Response>;
}

function expectNothingSaved() {
  expect(prismaMock.infraFlyOrgToken.upsert).not.toHaveBeenCalled();
  expect(prismaMock.project.update).not.toHaveBeenCalled();
  expect(logAuditEvent).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: true } as never);
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
  vi.mocked(infraCryptoConfigured).mockReturnValue(true);
  flyMock.listApps.mockResolvedValue([{ name: "web" }, { name: "api" }]);
  prismaMock.project.findUnique.mockResolvedValue({ id: "p1", name: "Ultrasound", flyOrgSlug: null });
  prismaMock.project.count.mockResolvedValue(0);
  prismaMock.project.findMany.mockResolvedValue([{ id: "p1" }]);
  prismaMock.infraFlyOrgToken.findUnique.mockResolvedValue(null);
});

describe("api.infra.fly-org access", () => {
  it.each([
    ["a member", { isCore: false, isAdmin: false }],
    ["Core who isn't Admin", { isCore: true, isAdmin: false }],
  ])("refuses %s", async (_who, roles) => {
    vi.mocked(getUserRoles).mockResolvedValue(roles as never);
    expect((await call({ orgSlug: "ultrasound", token: TOKEN })).status).toBe(403);
    expect(flyMock.listApps).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it("refuses while the infra-dashboard flag is off", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    expect((await call({ orgSlug: "ultrasound", token: TOKEN })).status).toBe(403);
    expectNothingSaved();
  });

  it("passes an unauthenticated response through", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    expect((await call({ orgSlug: "ultrasound", token: TOKEN })).status).toBe(401);
  });
});

describe("api.infra.fly-org validation", () => {
  it("rejects a malformed org slug or a blank token", async () => {
    for (const body of [
      { orgSlug: "Ultrasound Org", token: TOKEN },
      { orgSlug: "-ultra", token: TOKEN },
      { orgSlug: "ultrasound", token: "   " },
      { orgSlug: "ultrasound" },
    ]) {
      expect((await call(body)).status).toBe(400);
    }
    expect(flyMock.listApps).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it("refuses when tokens can't be encrypted", async () => {
    vi.mocked(infraCryptoConfigured).mockReturnValue(false);
    expect((await call({ orgSlug: "ultrasound", token: TOKEN })).status).toBe(503);
    expectNothingSaved();
  });

  it("404s an unknown project", async () => {
    prismaMock.project.findUnique.mockResolvedValue(null);
    expect((await call({ orgSlug: "ultrasound", token: TOKEN, projectId: "nope" })).status).toBe(404);
    expectNothingSaved();
  });

  it("refuses a project already linked to a different org", async () => {
    prismaMock.project.findUnique.mockResolvedValue({ id: "p1", name: "Ultrasound", flyOrgSlug: "dali-os" });
    const res = await call({ orgSlug: "ultrasound", token: TOKEN, projectId: "p1" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Ultrasound is already linked to the Fly org dali-os.");
    expect(flyMock.listApps).not.toHaveBeenCalled();
    expectNothingSaved();
  });
});

describe("api.infra.fly-org token check", () => {
  it("checks the token by listing the org's apps", async () => {
    await call({ orgSlug: "ultrasound", token: ` ${TOKEN} ` });
    expect(flyMock.listApps).toHaveBeenCalledWith(TOKEN, "ultrasound");
  });

  it("rejects a token Fly doesn't accept for the org", async () => {
    for (const status of [401, 403, 404]) {
      flyMock.listApps.mockRejectedValueOnce(new flyMock.FlyApiError(status, "nope"));
      const res = await call({ orgSlug: "ultrasound", token: TOKEN, projectId: "p1" });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(
        "Fly didn't accept this token for ultrasound. It needs to be an org token for that org.",
      );
    }
    expectNothingSaved();
  });

  it("reports Fly being unreachable without saving", async () => {
    flyMock.listApps.mockRejectedValue(new flyMock.FlyApiError(500, "Fly API 500 on /apps: boom"));
    const res = await call({ orgSlug: "ultrasound", token: TOKEN });
    expect(res.status).toBe(502);
    expect((await res.json()).error).not.toContain("boom");
    expectNothingSaved();
  });
});

describe("api.infra.fly-org saving", () => {
  it("stores the token encrypted and links a project as its whole org", async () => {
    const res = await call({ orgSlug: "ultrasound", token: TOKEN, projectId: "p1" });
    expect(await res.json()).toEqual({ ok: true, apps: 2, wholeOrg: true });
    expect(prismaMock.infraFlyOrgToken.upsert).toHaveBeenCalledWith({
      where: { orgSlug: "ultrasound" },
      create: { orgSlug: "ultrasound", tokenEnc: `enc:${TOKEN.length}`, createdById: "u1" },
      update: { tokenEnc: `enc:${TOKEN.length}`, createdById: "u1" },
    });
    expect(prismaMock.project.count.mock.calls[0][0].where).toEqual({ flyOrgSlug: "ultrasound", id: { not: "p1" } });
    expect(prismaMock.project.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { flyOrgSlug: "ultrasound", flyWholeOrg: true },
    });
    expect(refreshProjectInfra).toHaveBeenCalledWith("p1");
  });

  it("keeps per-app picking when another project already uses the org", async () => {
    prismaMock.project.count.mockResolvedValue(1);
    const res = await call({ orgSlug: "dali-os", token: TOKEN, projectId: "p1" });
    expect((await res.json()).wholeOrg).toBe(false);
    expect(prismaMock.project.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { flyOrgSlug: "dali-os", flyWholeOrg: false },
    });
  });

  it("only replaces the token for a project already in the org", async () => {
    prismaMock.project.findUnique.mockResolvedValue({ id: "p1", name: "Ultrasound", flyOrgSlug: "ultrasound" });
    const res = await call({ orgSlug: "ultrasound", token: TOKEN, projectId: "p1" });
    expect((await res.json()).wholeOrg).toBeNull();
    expect(prismaMock.infraFlyOrgToken.upsert).toHaveBeenCalled();
    expect(prismaMock.project.update).not.toHaveBeenCalled();
  });

  it("saves a token with no project and refreshes every project in the org", async () => {
    prismaMock.infraFlyOrgToken.findUnique.mockResolvedValue({ orgSlug: "dali-os" });
    prismaMock.project.findMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
    const res = await call({ orgSlug: "dali-os", token: TOKEN });
    expect(await res.json()).toEqual({ ok: true, apps: 2, wholeOrg: null });
    expect(prismaMock.project.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.project.update).not.toHaveBeenCalled();
    expect(vi.mocked(refreshProjectInfra).mock.calls).toEqual([["p1"], ["p2"]]);
    expect(vi.mocked(logAuditEvent).mock.calls[0][0].metadata).toMatchObject({ replacedToken: true, projectId: null });
  });

  it("audits the link without the token or its ciphertext", async () => {
    await call({ orgSlug: "ultrasound", token: TOKEN, projectId: "p1" });
    const event = vi.mocked(logAuditEvent).mock.calls[0][0];
    expect(event).toMatchObject({
      action: "infra.fly.org.link",
      userId: "u1",
      targetId: "ultrasound",
      metadata: { projectId: "p1", apps: 2, wholeOrg: true, replacedToken: false },
    });
    expect(JSON.stringify(event.metadata)).not.toContain("secret");
    expect(JSON.stringify(event.metadata)).not.toContain("enc:");
  });
});
