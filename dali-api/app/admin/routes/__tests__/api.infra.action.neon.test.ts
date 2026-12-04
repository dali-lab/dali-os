import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => new Response(null, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isAdmin: vi.fn(), getUserRoles: vi.fn(async () => ({ isCore: true })) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn(async () => true) }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/db.server", () => ({ prisma: { project: { update: vi.fn() } } }));
vi.mock("~/lib/infra/project-infra.server", () => ({ getProjectInfraCreds: vi.fn() }));
vi.mock("~/lib/infra/fly.server", () => ({}));
vi.mock("~/lib/infra/guard.server", () => ({
  assertFlyAppMutable: vi.fn(),
  assertNeonProjectMutable: vi.fn(),
  ProtectedResourceError: class extends Error {},
}));
vi.mock("~/lib/infra/neon.server", () => ({ getProjectQuota: vi.fn(), setProjectQuota: vi.fn() }));
vi.mock("~/lib/infra/vaultwarden.server", () => ({}));
vi.mock("~/lib/infra/vault-sync.server", () => ({}));
vi.mock("~/jobs/infra-snapshot.server", () => ({}));
vi.mock("~/lib/log.server", () => ({ logError: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { isAdmin, isCore } from "~/lib/roles";
import { logAuditEvent } from "~/lib/audit";
import { getProjectInfraCreds } from "~/lib/infra/project-infra.server";
import { assertNeonProjectMutable } from "~/lib/infra/guard.server";
import * as neon from "~/lib/infra/neon.server";
import { action } from "~/admin/routes/api.infra.action";

const post = (body: Record<string, unknown>) =>
  action({
    request: new Request("http://x/api/infra/action", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    params: {},
    context: {},
  } as never) as Promise<Response>;

const raise = (computeHours: number) => post({ intent: "neon.quota.raise", projectId: "p1", neonProjectId: "np-1", computeHours });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isAdmin).mockResolvedValue(false);
  vi.mocked(getProjectInfraCreds).mockResolvedValue({ projectId: "p1", neonProjectIds: ["np-1"] } as never);
  vi.mocked(neon.getProjectQuota).mockResolvedValue({ computeTimeSeconds: 1000 * 3600 } as never);
  vi.mocked(neon.setProjectQuota).mockResolvedValue(undefined);
});

describe("neon.quota.raise", () => {
  it("lets Core raise the compute limit, sending only compute so the rest is kept by setProjectQuota", async () => {
    const res = await raise(2000);
    expect(await res.json()).toEqual({ ok: true });
    expect(neon.setProjectQuota).toHaveBeenCalledWith("np-1", { compute_time_seconds: 2000 * 3600 });
    expect(vi.mocked(logAuditEvent).mock.calls[0][0]).toMatchObject({
      action: "infra.neon.quota",
      targetId: "np-1",
      metadata: expect.objectContaining({ raised: true, compute_time_seconds: 7_200_000 }),
    });
  });

  it.each([1000, 500])("refuses %i hours, which isn't higher than the current limit", async (hours) => {
    const res = await raise(hours);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "The new limit has to be higher than the current one." });
    expect(neon.setProjectQuota).not.toHaveBeenCalled();
  });

  it("raises a database that has no compute limit yet", async () => {
    vi.mocked(neon.getProjectQuota).mockResolvedValue({ computeTimeSeconds: null } as never);
    expect((await raise(100)).status).toBe(200);
  });

  it("refuses non-Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await raise(2000)).status).toBe(403);
  });

  it("refuses a database that isn't linked to the project", async () => {
    vi.mocked(getProjectInfraCreds).mockResolvedValue({ projectId: "p1", neonProjectIds: ["other"] } as never);
    expect((await raise(2000)).status).toBe(403);
    expect(neon.setProjectQuota).not.toHaveBeenCalled();
  });

  it("checks the protected list", async () => {
    await raise(2000);
    expect(assertNeonProjectMutable).toHaveBeenCalledWith("np-1");
  });

  it.each([0, -5, 1.5])("rejects %s hours", async (hours) => {
    expect((await raise(hours)).status).toBe(400);
  });

  it("says a reached limit in plain words when Neon answers 423", async () => {
    vi.mocked(neon.setProjectQuota).mockRejectedValue(Object.assign(new Error("Neon API 423 on /projects/np-1: quota"), { name: "NeonApiError", status: 423 }));
    const res = await raise(2000);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "The database reached its monthly limit. Raise the limit to restart it." });
  });
});
