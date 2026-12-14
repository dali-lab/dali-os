import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => new Response(null, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(async () => ({ isCore: true })) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn(async () => true) }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/log.server", () => ({ logError: vi.fn() }));
vi.mock("~/lib/env.server", () => ({ getEnv: () => ({}) }));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/infra/crypto.server", () => ({ infraCryptoConfigured: vi.fn(() => true) }));
vi.mock("~/lib/infra/fly-org.server", () => ({ verifyFlyOrgToken: vi.fn(), saveFlyOrgToken: vi.fn(async () => ({ replaced: false })) }));
vi.mock("~/lib/infra/fly.server", async (orig) => ({ ...(await orig<typeof import("~/lib/infra/fly.server")>()), lookupApp: vi.fn() }));
vi.mock("~/lib/infra/neon.server", async (orig) => ({ ...(await orig<typeof import("~/lib/infra/neon.server")>()), neonConfigured: vi.fn(() => true) }));
vi.mock("~/lib/infra/project-infra.server", () => ({ getFlyWriteTokenForOrg: vi.fn() }));
vi.mock("~/lib/infra/provision.server", () => ({ listProvisionTargets: vi.fn(async () => ({ neonOrgs: ["org-1"], flyOrgs: ["trail"] })) }));
vi.mock("~/lib/infra/setup/form-options.server", () => ({ getSetupFormOptions: vi.fn() }));
vi.mock("~/lib/infra/setup/github.server", () => ({ listSetupTemplates: vi.fn(async () => [{ name: "react-template", badge: "deploys", description: null, pushedAt: null }]) }));
vi.mock("~/lib/infra/setup/run.server", async () => {
  class SetupConflictError extends Error {}
  return {
    SetupConflictError,
    startSetupRun: vi.fn(async () => "run1"),
    executeRun: vi.fn(),
    getRunView: vi.fn(async () => ({ id: "run1", status: "running", executing: false })),
    refreshRun: vi.fn(),
    cancelRun: vi.fn(),
    resumeRun: vi.fn(),
    retryStep: vi.fn(),
    skipStep: vi.fn(),
    removeCreated: vi.fn(async () => [{ name: "trail-map", ok: true }]),
  };
});

import { requireAuth, forbidden } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { logAuditEvent } from "~/lib/audit";
import { saveFlyOrgToken, verifyFlyOrgToken } from "~/lib/infra/fly-org.server";
import * as fly from "~/lib/infra/fly.server";
import { neonConfigured } from "~/lib/infra/neon.server";
import { getFlyWriteTokenForOrg } from "~/lib/infra/project-infra.server";
import { getSetupFormOptions } from "~/lib/infra/setup/form-options.server";
import * as runs from "~/lib/infra/setup/run.server";
import { action, loader } from "~/admin/routes/api.infra.setup";

const post = (body: Record<string, unknown>) =>
  action({
    request: new Request("http://x/api/infra/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    params: {},
    context: {},
  } as never) as Promise<Response>;

const get = (qs: string) =>
  loader({ request: new Request(`http://x/api/infra/setup?${qs}`), params: {}, context: {} } as never) as Promise<Response>;

const startOptions = {
  connect: true,
  database: { orgId: "org-1", name: "trail-map", stagingBranch: true },
  app: { orgSlug: "trail", name: "trail-map", size: "shared-1x-1gb" },
  repo: { template: "react-template", name: "trail-map", teamAccess: true },
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.GITHUB_ORG = "dali-lab";
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: true } as never);
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
  vi.mocked(getFlyWriteTokenForOrg).mockResolvedValue("FlyV1 stored");
  vi.mocked(fly.lookupApp).mockResolvedValue({ exists: false });
  vi.mocked(neonConfigured).mockReturnValue(true);
  vi.mocked(runs.getRunView).mockResolvedValue({ id: "run1", status: "running", executing: false } as never);
  vi.mocked(runs.removeCreated).mockResolvedValue([{ name: "trail-map", ok: true }]);
});

describe("access", () => {
  it("refuses signed-out requests", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    expect((await post({ intent: "cancel", runId: "r" })).status).toBe(401);
    expect((await get("view=run&projectId=p1")).status).toBe(401);
  });

  it("refuses members who are not Core or Admin", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as never);
    expect((await post({ intent: "start", projectId: "p1", options: startOptions })).status).toBe(403);
    expect((await get("view=options&projectId=p1")).status).toBe(403);
    expect(forbidden).toHaveBeenCalled();
    expect(runs.startSetupRun).not.toHaveBeenCalled();
  });

  it.each([
    ["start", { projectId: "p1", options: startOptions }],
    ["start with a pasted token", { projectId: "p1", options: startOptions, flyToken: "FlyV1 mine" }],
    ["resume", { runId: "run1" }],
    ["retry", { runId: "run1", step: "connect" }],
    ["remove", { runId: "run1" }],
    ["skip", { runId: "run1", step: "team" }],
    ["cancel", { runId: "run1" }],
  ])("refuses %s from Core who isn't Admin, but still lets them read", async (name, body) => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: false } as never);
    expect((await post({ intent: name.split(" ")[0], ...body })).status).toBe(403);
    for (const fn of ["startSetupRun", "executeRun", "resumeRun", "retryStep", "removeCreated", "skipStep", "cancelRun"] as const) {
      expect(runs[fn]).not.toHaveBeenCalled();
    }
    expect(saveFlyOrgToken).not.toHaveBeenCalled();
    expect((await get("view=run&projectId=p1")).status).toBe(200);
  });

  it("refuses when infra-dashboard is off", async () => {
    vi.mocked(isFeatureEnabled).mockImplementation(async (key) => key !== "infra-dashboard");
    expect((await post({ intent: "cancel", runId: "r" })).status).toBe(403);
    expect((await get("view=templates")).status).toBe(403);
    expect(runs.cancelRun).not.toHaveBeenCalled();
  });

  it("rejects unknown intents", async () => {
    expect((await post({ intent: "explode" })).status).toBe(400);
  });
});

describe("loader", () => {
  it("returns the form options for a project", async () => {
    vi.mocked(getSetupFormOptions).mockResolvedValue({ suggestedName: "trail-map" } as never);
    expect(await (await get("view=options&projectId=p1")).json()).toEqual({ options: { suggestedName: "trail-map" } });
  });

  it("404s an unknown project and needs a project id", async () => {
    vi.mocked(getSetupFormOptions).mockResolvedValue(null);
    expect((await get("view=options&projectId=nope")).status).toBe(404);
    expect((await get("view=options")).status).toBe(400);
  });

  it("lists templates", async () => {
    expect((await (await get("view=templates")).json()).templates[0].name).toBe("react-template");
  });

  it("re-checks a waiting run before returning it", async () => {
    const body = await (await get("view=run&projectId=p1")).json();
    expect(runs.refreshRun).toHaveBeenCalledWith("run1");
    expect(body.run.id).toBe("run1");
  });

  it("does not refresh a run that is executing or finished", async () => {
    vi.mocked(runs.getRunView).mockResolvedValue({ id: "r", status: "running", executing: true } as never);
    await get("view=run&runId=r");
    expect(runs.refreshRun).not.toHaveBeenCalled();
  });

  it("returns null when there is no run", async () => {
    vi.mocked(runs.getRunView).mockResolvedValue(null);
    expect(await (await get("view=run&projectId=p1")).json()).toEqual({ run: null });
  });

  it("rejects an unknown view", async () => {
    expect((await get("view=other")).status).toBe(400);
  });
});

describe("check", () => {
  it("reports a rejected token in plain words", async () => {
    vi.mocked(verifyFlyOrgToken).mockResolvedValue({ ok: false, status: 400, error: "Fly didn't accept this token for trail. It needs to be an org token for that org." });
    const body = await (await post({ intent: "check", projectId: "p1", orgSlug: "trail", token: "FlyV1 bad" })).json();
    expect(body.token).toEqual({ ok: false, orgSlug: "trail", error: "Fly didn't accept this token for trail. It needs to be an org token for that org." });
    expect(body.name).toBeUndefined();
  });

  it("checks the app name with the pasted token once it works", async () => {
    vi.mocked(verifyFlyOrgToken).mockResolvedValue({ ok: true, apps: 1 });
    vi.mocked(fly.lookupApp).mockResolvedValue({ exists: true, visible: false, orgSlug: null });
    const body = await (await post({ intent: "check", projectId: "p1", orgSlug: "trail", token: "FlyV1 ok", appName: "trail-map" })).json();
    expect(fly.lookupApp).toHaveBeenCalledWith("FlyV1 ok", "trail-map");
    expect(body).toEqual({ token: { ok: true, orgSlug: "trail" }, name: { ok: false, appName: "trail-map", error: "Another Fly app already uses this name." } });
  });

  it("checks the name with the stored org token for a linked org", async () => {
    const body = await (await post({ intent: "check", projectId: "p1", orgSlug: "trail", appName: "trail-map" })).json();
    expect(fly.lookupApp).toHaveBeenCalledWith("FlyV1 stored", "trail-map");
    expect(body.name).toEqual({ ok: true, appName: "trail-map" });
  });

  it("explains a badly formed or protected name without calling Fly", async () => {
    const bad = await (await post({ intent: "check", projectId: "p1", orgSlug: "trail", appName: "Bad Name" })).json();
    expect(bad.name.ok).toBe(false);
    const prot = await (await post({ intent: "check", projectId: "p1", orgSlug: "trail", appName: "dali-api-prod" })).json();
    expect(prot.name).toEqual({ ok: false, appName: "dali-api-prod", error: "That name belongs to a protected DALI OS app." });
    expect(fly.lookupApp).not.toHaveBeenCalled();
  });
});

describe("start", () => {
  it("starts and runs the setup for a linked org", async () => {
    const res = await post({ intent: "start", projectId: "p1", options: startOptions });
    expect(await res.json()).toMatchObject({ ok: true, run: { id: "run1" } });
    expect(runs.startSetupRun).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1", userId: "u1", options: startOptions }));
    expect(runs.executeRun).toHaveBeenCalledWith("run1");
    expect(saveFlyOrgToken).not.toHaveBeenCalled();
  });

  it("verifies and saves a pasted org token, audits the link, and never puts it in the run options", async () => {
    vi.mocked(getFlyWriteTokenForOrg).mockResolvedValue(null);
    vi.mocked(verifyFlyOrgToken).mockResolvedValue({ ok: true, apps: 0 });
    const res = await post({ intent: "start", projectId: "p1", options: startOptions, flyToken: "FlyV1 fresh" });
    expect(res.status).toBe(200);
    expect(saveFlyOrgToken).toHaveBeenCalledWith("trail", "FlyV1 fresh", "u1");
    expect(vi.mocked(logAuditEvent).mock.calls[0][0]).toMatchObject({ action: "infra.fly.org.link", targetId: "trail" });
    expect(JSON.stringify(vi.mocked(runs.startSetupRun).mock.calls)).not.toContain("fresh");
    expect(JSON.stringify(vi.mocked(logAuditEvent).mock.calls)).not.toContain("fresh");
  });

  it("rejects a pasted token Fly refuses, and starts nothing", async () => {
    vi.mocked(verifyFlyOrgToken).mockResolvedValue({ ok: false, status: 400, error: "Fly didn't accept this token for trail. It needs to be an org token for that org." });
    const res = await post({ intent: "start", projectId: "p1", options: startOptions, flyToken: "FlyV1 bad" });
    expect(res.status).toBe(400);
    expect(saveFlyOrgToken).not.toHaveBeenCalled();
    expect(runs.startSetupRun).not.toHaveBeenCalled();
  });

  it("needs a token for an org DALI OS has not linked", async () => {
    vi.mocked(getFlyWriteTokenForOrg).mockResolvedValue(null);
    const res = await post({ intent: "start", projectId: "p1", options: startOptions });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("no Fly token for trail");
  });

  it("refuses a taken app name with a conflict", async () => {
    vi.mocked(fly.lookupApp).mockResolvedValue({ exists: true, visible: true, orgSlug: "trail" });
    const res = await post({ intent: "start", projectId: "p1", options: startOptions });
    expect(res.status).toBe(409);
    expect(runs.startSetupRun).not.toHaveBeenCalled();
  });

  it("refuses protected app names, unknown Neon orgs and unknown templates", async () => {
    expect((await post({ intent: "start", projectId: "p1", options: { ...startOptions, app: { ...startOptions.app, name: "dali-api-prod" } } })).status).toBe(400);
    expect((await post({ intent: "start", projectId: "p1", options: { ...startOptions, database: { ...startOptions.database, orgId: "someone-elses" } } })).status).toBe(400);
    expect((await post({ intent: "start", projectId: "p1", options: { ...startOptions, repo: { ...startOptions.repo, template: "not-listed" } } })).status).toBe(400);
    expect(runs.startSetupRun).not.toHaveBeenCalled();
  });

  it("validates names and sizes", async () => {
    expect((await post({ intent: "start", projectId: "p1", options: { ...startOptions, app: { ...startOptions.app, name: "UPPER" } } })).status).toBe(400);
    expect((await post({ intent: "start", projectId: "p1", options: { ...startOptions, app: { ...startOptions.app, size: "huge" } } })).status).toBe(400);
    expect((await post({ intent: "start", projectId: "p1", options: { ...startOptions, repo: { ...startOptions.repo, name: "bad name" } } })).status).toBe(400);
  });

  it("needs Neon and GitHub to be connected for those parts", async () => {
    vi.mocked(neonConfigured).mockReturnValue(false);
    expect((await post({ intent: "start", projectId: "p1", options: startOptions })).status).toBe(400);
    vi.mocked(neonConfigured).mockReturnValue(true);
    delete process.env.GITHUB_ORG;
    expect((await post({ intent: "start", projectId: "p1", options: startOptions })).status).toBe(400);
  });

  it("turns a conflict from the run into a 409 with its message", async () => {
    vi.mocked(runs.startSetupRun).mockRejectedValueOnce(new runs.SetupConflictError("Setup is already running for this project."));
    const res = await post({ intent: "start", projectId: "p1", options: startOptions });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Setup is already running for this project.");
  });

  it("never returns raw provider text", async () => {
    vi.mocked(runs.executeRun).mockRejectedValueOnce(new fly.FlyApiError(500, 'Fly API 500 on /apps: {"secret":"x"}'));
    const res = await post({ intent: "start", projectId: "p1", options: startOptions });
    expect(res.status).toBe(502);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("secret");
    expect(text).not.toContain("/apps");
  });
});

describe("run actions", () => {
  it.each([
    ["cancel", "cancelRun", {}],
    ["resume", "resumeRun", {}],
    ["retry", "retryStep", { step: "repo" }],
    ["skip", "skipStep", { step: "team" }],
  ] as const)("%s calls the run with the signed-in user", async (intent, fn, extra) => {
    const res = await post({ intent, runId: "run1", ...extra });
    expect(res.status).toBe(200);
    const call = vi.mocked(runs[fn] as never as (...a: unknown[]) => unknown).mock.calls[0];
    expect(call[0]).toBe("run1");
    expect(call.at(-1)).toMatchObject({ userId: "u1" });
  });

  it("rejects an unknown step key", async () => {
    expect((await post({ intent: "retry", runId: "run1", step: "nope" })).status).toBe(400);
  });

  it("remove returns each deletion", async () => {
    const body = await (await post({ intent: "remove", runId: "run1" })).json();
    expect(body).toMatchObject({ ok: true, results: [{ name: "trail-map", ok: true }] });
  });

  it("remove reports ok false when something could not be deleted", async () => {
    vi.mocked(runs.removeCreated).mockResolvedValue([{ name: "a", ok: false, error: "nope" }]);
    expect((await (await post({ intent: "remove", runId: "run1" })).json()).ok).toBe(false);
  });

  it("returns a conflict message from a run action", async () => {
    vi.mocked(runs.cancelRun).mockRejectedValueOnce(new runs.SetupConflictError("Setup isn't running."));
    const res = await post({ intent: "cancel", runId: "run1" });
    expect(res.status).toBe(409);
  });
});
