import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app, branch, endpoint, fleet, machine, neonProject } from "~/lib/infra/__tests__/fleet-fixture";

const { prismaMock, loadProjectInfra, listKnownOrgs, creds, openPrs, refreshProject } = vi.hoisted(() => ({
  prismaMock: { project: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() } },
  loadProjectInfra: vi.fn(),
  listKnownOrgs: vi.fn(),
  creds: vi.fn(),
  openPrs: vi.fn(),
  refreshProject: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/log.server", () => ({ logError: vi.fn() }));
vi.mock("~/jobs/infra-snapshot.server", () => ({ refreshProjectInfra: refreshProject }));
vi.mock("~/lib/infra/project-infra.server", () => ({ getProjectInfraCreds: creds }));
vi.mock("~/lib/infra/dashboard.server", () => ({ loadProjectInfra, listKnownOrgs }));
vi.mock("~/lib/infra/open-prs.server", () => ({ openPullNumbers: openPrs }));
vi.mock("~/lib/infra/fly.server", () => ({ destroyApp: vi.fn() }));
vi.mock("~/lib/infra/neon.server", () => ({ listBranches: vi.fn(), deleteBranch: vi.fn(), pollOperations: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { logAuditEvent } from "~/lib/audit";
import * as fly from "~/lib/infra/fly.server";
import * as neon from "~/lib/infra/neon.server";
import { action } from "~/admin/routes/api.infra.console";

const m = <T,>(fn: T) => fn as unknown as ReturnType<typeof vi.fn>;
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

function call(body: unknown) {
  const request = new Request("http://x/api/infra/console", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return action({ request } as Parameters<typeof action>[0]) as Promise<Response>;
}

const roles = (over = {}) => m(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: true, ...over });

const deserto = () =>
  fleet({
    projectId: "p1",
    name: "Deserto",
    neonOrgId: "org",
    neonProjectIds: ["np-1"],
    flyOrgSlug: "deserto",
    neon: {
      orgId: "org",
      projects: [
        neonProject({
          branches: [
            branch("b0", "main", { default: true }),
            branch("b1", "old-a", { createdAt: ago(60) }),
            branch("b2", "old-b", { createdAt: ago(70) }),
            branch("b3", "fresh", { createdAt: ago(3) }),
          ],
          endpoints: [endpoint("b2", "idle", { lastActive: ago(70) })],
        }),
      ],
    },
    fly: {
      orgSlug: "deserto",
      apps: [
        app("old-web", [machine({ state: "stopped", lastEventAt: ago(120) })]),
        app("live-web"),
        app("dali-api-pr-5", [machine({ state: "stopped", lastEventAt: ago(120) })]),
        app("dali-api-pr-6", [machine({ state: "stopped", lastEventAt: ago(120) })]),
      ],
    },
  });

beforeEach(() => {
  vi.resetAllMocks();
  m(requireAuth).mockResolvedValue({ ok: true, user: { sub: "ada" } });
  roles();
  m(isFeatureEnabled).mockResolvedValue(true);
  loadProjectInfra.mockResolvedValue(deserto());
  creds.mockResolvedValue({ flyWriteToken: "fly-write-fake" });
  openPrs.mockResolvedValue([5]);
  m(neon.listBranches).mockResolvedValue([
    branch("b0", "main", { default: true }),
    branch("b1", "old-a"),
    branch("b2", "old-b"),
    branch("b3", "fresh"),
  ]);
  m(neon.deleteBranch).mockResolvedValue([]);
  m(neon.pollOperations).mockResolvedValue(undefined);
  m(fly.destroyApp).mockResolvedValue(undefined);
});

afterEach(() => {
  delete process.env.INFRA_PROTECTED_NEON_PROJECTS;
  delete process.env.INFRA_PROTECTED_FLY_APPS;
});

const branches = (...ids: string[]) => ({
  intent: "cleanup.branches",
  projectId: "p1",
  items: ids.map((branchId) => ({ neonProjectId: "np-1", branchId })),
});

describe("access", () => {
  it.each([
    ["Core is signed out", () => m(requireAuth).mockResolvedValue({ ok: false, response: new Response("no", { status: 401 }) }), 401],
    ["the viewer isn't Core", () => roles({ isCore: false, isAdmin: false }), 403],
    ["the flag is off", () => m(isFeatureEnabled).mockResolvedValue(false), 403],
    ["Core isn't an admin, for a bulk delete", () => roles({ isAdmin: false }), 403],
  ])("refuses when %s", async (_, setup, status) => {
    setup();
    expect((await call(branches("b1"))).status).toBe(status);
    expect(neon.deleteBranch).not.toHaveBeenCalled();
  });

  it("refuses an app delete for Core who isn't an admin", async () => {
    roles({ isAdmin: false });
    expect((await call({ intent: "cleanup.apps", items: [{ projectId: "p1", app: "old-web" }] })).status).toBe(403);
    expect(fly.destroyApp).not.toHaveBeenCalled();
  });

  it("rejects an empty or oversized list", async () => {
    expect((await call({ ...branches(), items: [] })).status).toBe(400);
    expect((await call(branches(...Array.from({ length: 26 }, (_, i) => `b${i}`)))).status).toBe(400);
  });
});

describe("cleanup.branches", () => {
  it("deletes idle branches, waits for Neon and audits each one", async () => {
    const res = await call(branches("b1", "b2"));
    expect(await res.json()).toEqual({ ok: true, done: 2, total: 2, failed: [] });
    expect(neon.deleteBranch).toHaveBeenCalledWith("np-1", "b1");
    expect(neon.deleteBranch).toHaveBeenCalledWith("np-1", "b2");
    expect(neon.pollOperations).toHaveBeenCalledTimes(2);
    expect(m(logAuditEvent).mock.calls.map((c) => [c[0].action, c[0].targetId, c[0].metadata.name, c[0].metadata.bulk])).toEqual([
      ["infra.neon.destroy", "b1", "old-a", true],
      ["infra.neon.destroy", "b2", "old-b", true],
    ]);
  });

  it("never deletes a default branch, a branch used lately or one that isn't listed", async () => {
    const body = await (await call(branches("b0", "b3", "nope"))).json();
    expect(body.done).toBe(0);
    expect(body.failed.map((f: { name: string }) => f.name)).toEqual(["main", "fresh", "nope"]);
    expect(neon.deleteBranch).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("re-checks the live branch and refuses one that became production", async () => {
    m(neon.listBranches).mockResolvedValue([branch("b1", "production")]);
    const body = await (await call(branches("b1"))).json();
    expect(body.failed).toEqual([{ name: "old-a", reason: "It isn't up for cleanup anymore." }]);
    expect(neon.deleteBranch).not.toHaveBeenCalled();
  });

  it("refuses a protected database", async () => {
    process.env.INFRA_PROTECTED_NEON_PROJECTS = "np-1";
    const body = await (await call(branches("b1"))).json();
    expect(body.failed).toEqual([{ name: "old-a", reason: "It is a protected platform resource." }]);
    expect(neon.deleteBranch).not.toHaveBeenCalled();
  });

  it("reports the ones that failed with plain reasons and carries on", async () => {
    m(neon.deleteBranch).mockRejectedValueOnce(
      Object.assign(new Error("Neon API 409 on /projects/np-1: endpoint is running"), { name: "NeonApiError", status: 409 }),
    );
    const body = await (await call(branches("b1", "b2"))).json();
    expect(body.done).toBe(1);
    expect(body.failed).toEqual([{ name: "old-a", reason: "Neon didn't delete it because its compute is running." }]);
    expect(JSON.stringify(body)).not.toMatch(/API|\/projects/);
    expect(logAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("is not found for an unknown project, and fails every item when Neon can't be listed", async () => {
    loadProjectInfra.mockResolvedValue(null);
    expect((await call(branches("b1"))).status).toBe(404);
    loadProjectInfra.mockResolvedValue(deserto());
    m(neon.listBranches).mockRejectedValue(new Error("down"));
    const body = await (await call(branches("b1"))).json();
    expect(body.done).toBe(0);
    expect(neon.deleteBranch).not.toHaveBeenCalled();
  });
});

describe("cleanup.apps", () => {
  const apps = (...names: string[]) => ({ intent: "cleanup.apps", items: names.map((app) => ({ projectId: "p1", app })) });

  it("destroys asleep apps with the org token and audits each", async () => {
    const body = await (await call(apps("old-web", "dali-api-pr-6"))).json();
    expect(body).toEqual({ ok: true, done: 2, total: 2, failed: [] });
    expect(fly.destroyApp).toHaveBeenCalledWith("fly-write-fake", "old-web");
    expect(fly.destroyApp).toHaveBeenCalledWith("fly-write-fake", "dali-api-pr-6");
    expect(m(logAuditEvent).mock.calls.map((c) => [c[0].action, c[0].targetId, c[0].metadata.bulk])).toEqual([
      ["infra.fly.destroy", "old-web", true],
      ["infra.fly.destroy", "dali-api-pr-6", true],
    ]);
  });

  it("leaves a preview app whose pull request is still open", async () => {
    const body = await (await call(apps("dali-api-pr-5"))).json();
    expect(body.failed).toEqual([{ name: "dali-api-pr-5", reason: "Its pull request is still open." }]);
    expect(fly.destroyApp).not.toHaveBeenCalled();
  });

  it("leaves every preview app alone when GitHub can't say what is open", async () => {
    openPrs.mockResolvedValue(null);
    const body = await (await call(apps("dali-api-pr-6", "old-web"))).json();
    expect(body.done).toBe(1);
    expect(fly.destroyApp).toHaveBeenCalledTimes(1);
    expect(fly.destroyApp).toHaveBeenCalledWith("fly-write-fake", "old-web");
  });

  it("refuses a protected app, a running app and one the project doesn't own", async () => {
    process.env.INFRA_PROTECTED_FLY_APPS = "old-web";
    const body = await (await call(apps("old-web", "live-web", "stranger", "dali-api-prod"))).json();
    expect(body.done).toBe(0);
    expect(body.failed.map((f: { name: string; reason: string }) => [f.name, f.reason])).toEqual([
      ["old-web", "It is a protected platform resource."],
      ["live-web", "It isn't up for cleanup anymore."],
      ["stranger", "It isn't up for cleanup anymore."],
      ["dali-api-prod", "It is a protected platform resource."],
    ]);
    expect(fly.destroyApp).not.toHaveBeenCalled();
  });

  it("says so when DALI OS has no Fly token for the project", async () => {
    creds.mockResolvedValue({ flyWriteToken: null });
    const body = await (await call(apps("old-web"))).json();
    expect(body.failed[0].reason).toBe("DALI OS has no Fly token for this project's org.");
  });

  it("keeps going after a Fly failure and never shows the raw text", async () => {
    m(fly.destroyApp).mockRejectedValueOnce(Object.assign(new Error("Fly API 401 on /apps/old-web: {token}"), { name: "FlyApiError", status: 401 }));
    const body = await (await call(apps("old-web", "dali-api-pr-6"))).json();
    expect(body.done).toBe(1);
    expect(body.failed).toEqual([{ name: "old-web", reason: "Fly didn't accept the org token. Paste a new one to continue." }]);
  });
});

describe("neon.assign", () => {
  const assign = { intent: "neon.assign", projectId: "p2", neonProjectId: "np-9" };
  beforeEach(() => {
    roles({ isAdmin: false });
    prismaMock.project.findUnique.mockResolvedValue({ id: "p2", name: "Trails", kind: "Standard", neonOrgId: null });
    prismaMock.project.findFirst.mockResolvedValue(null);
    listKnownOrgs.mockResolvedValue({ neon: [{ orgId: "org", resources: [{ id: "np-9", name: "Trails db" }] }] });
  });

  it("lets Core link a shared-org database, setting the org when the project has none", async () => {
    const res = await call(assign);
    expect(await res.json()).toEqual({ ok: true, projectName: "Trails", databaseName: "Trails db" });
    expect(prismaMock.project.update).toHaveBeenCalledWith({
      where: { id: "p2" },
      data: { neonProjectIds: { push: "np-9" }, neonOrgId: "org" },
    });
    expect(logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "infra.neon.assign", targetId: "np-9", metadata: { projectId: "p2", databaseName: "Trails db", neonOrgId: "org" } }));
    expect(refreshProject).toHaveBeenCalledWith("p2");
  });

  it("keeps the project's own Neon org", async () => {
    prismaMock.project.findUnique.mockResolvedValue({ id: "p2", name: "Trails", kind: "Standard", neonOrgId: "org" });
    await call(assign);
    expect(prismaMock.project.update.mock.calls[0][0].data).toEqual({ neonProjectIds: { push: "np-9" } });
  });

  it.each([
    ["an unknown project", () => prismaMock.project.findUnique.mockResolvedValue(null), 404],
    ["a board", () => prismaMock.project.findUnique.mockResolvedValue({ id: "p2", name: "Core", kind: "CoreBoard", neonOrgId: null }), 404],
    ["a database that isn't in the org", () => listKnownOrgs.mockResolvedValue({ neon: [] }), 404],
    ["a database another project has", () => prismaMock.project.findFirst.mockResolvedValue({ name: "Deserto" }), 409],
    ["a project in another Neon org", () => prismaMock.project.findUnique.mockResolvedValue({ id: "p2", name: "Trails", kind: "Standard", neonOrgId: "other" }), 409],
  ])("refuses %s", async (_, setup, status) => {
    setup();
    expect((await call(assign)).status).toBe(status);
    expect(prismaMock.project.update).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("is closed to people who aren't Core", async () => {
    roles({ isCore: false, isAdmin: false });
    expect((await call(assign)).status).toBe(403);
  });
});
