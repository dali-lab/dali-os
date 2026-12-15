import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  project: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn(), count: vi.fn() },
  projectAssignment: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/log.server", () => ({ logError: vi.fn() }));
vi.mock("~/lib/env.server", () => ({ getEnv: () => ({}) }));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(async () => ({ id: "t1" })) }));
vi.mock("~/projects/lib/github-team-sync", () => ({ syncProjectTeam: vi.fn() }));
vi.mock("~/lib/infra/project-infra.server", () => ({ getFlyWriteTokenForOrg: vi.fn(async () => "FlyV1 org-token") }));
vi.mock("~/lib/infra/vault-sync.server", () => ({ createProjectVaultGroup: vi.fn() }));
vi.mock("~/lib/infra/vaultwarden.server", () => ({ vaultwardenConfigured: vi.fn(() => true) }));
vi.mock("~/lib/infra/fly.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/infra/fly.server")>()),
  lookupApp: vi.fn(),
  createApp: vi.fn(),
  allocateIp: vi.fn(),
  setSecret: vi.fn(),
  mintDeployToken: vi.fn(),
  listMachines: vi.fn(),
  createPlaceholderMachine: vi.fn(),
}));
vi.mock("~/lib/infra/neon.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/infra/neon.server")>()),
  createProject: vi.fn(),
  pollOperations: vi.fn(),
  setProjectQuota: vi.fn(),
  listBranches: vi.fn(),
  createBranch: vi.fn(),
  getConnectionUri: vi.fn(),
}));
vi.mock("../github.server", () => ({
  githubOrg: () => "dali-lab",
  withPermission: async (_p: string, fn: () => Promise<unknown>) => fn(),
  repoExists: vi.fn(),
  createRepo: vi.fn(),
  waitForRepoContent: vi.fn(),
  fileExists: vi.fn(),
  putFile: vi.fn(),
  setActionsSecret: vi.fn(),
  latestDeployRun: vi.fn(),
  dispatchDeploy: vi.fn(),
}));

import { logAuditEvent } from "~/lib/audit";
import * as fly from "~/lib/infra/fly.server";
import * as neon from "~/lib/infra/neon.server";
import { getFlyWriteTokenForOrg } from "~/lib/infra/project-infra.server";
import { createProjectVaultGroup } from "~/lib/infra/vault-sync.server";
import { vaultwardenConfigured } from "~/lib/infra/vaultwarden.server";
import { syncProjectTeam } from "~/projects/lib/github-team-sync";
import * as gh from "../github.server";
import { NEON_DEFAULT_QUOTA, PartialStepError, STEP_FUNCTIONS, type StepContext } from "../steps.server";
import type { SetupOptions, SetupResource } from "../types";

const NOW = new Date("2026-12-05T12:00:00Z");

function ctx(options: Partial<SetupOptions> = {}, extra: Partial<StepContext> = {}): StepContext & { added: SetupResource[] } {
  const added: SetupResource[] = [];
  const resources: SetupResource[] = extra.resources ?? [];
  return {
    runId: "run1",
    projectId: "p1",
    userId: "u1",
    options: { connect: true, ...options },
    resources,
    state: { status: "running", startedAt: NOW.toISOString() },
    now: NOW,
    redeploy: false,
    addResource: async (r) => {
      added.push(r);
      resources.push(r);
    },
    added,
    ...extra,
  } as StepContext & { added: SetupResource[] };
}

const baseProject = {
  name: "Trail Map",
  flyOrgSlug: null,
  flyAppNames: [] as string[],
  neonProjectIds: [] as string[],
  githubTeamSlug: null,
  repoUrls: [] as string[],
  vaultwardenGroupId: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  process.env.GITHUB_ORG = "dali-lab";
  vi.mocked(getFlyWriteTokenForOrg).mockResolvedValue("FlyV1 org-token");
  vi.mocked(vaultwardenConfigured).mockReturnValue(true);
  db.project.findUnique.mockResolvedValue({ ...baseProject });
  db.project.count.mockResolvedValue(0);
});

describe("database step", () => {
  const options = { database: { orgId: "org-1", name: "trail-map", stagingBranch: true } };

  it("creates the project, sets the default quota with all five values, and adds staging", async () => {
    vi.mocked(neon.createProject).mockResolvedValue({ projectId: "neon-1", operations: [{ id: "op" }] });
    vi.mocked(neon.listBranches).mockResolvedValue([{ id: "b0", name: "main", parentId: null, createdAt: null, default: true }]);
    vi.mocked(neon.createBranch).mockResolvedValue({ branchId: "b1", operations: [{ id: "op2" }] });
    const c = ctx(options);
    const out = await STEP_FUNCTIONS.database(c);
    expect(out).toEqual({ status: "done", message: "Production and staging branches, 1,000 CU-hour limit" });
    expect(neon.setProjectQuota).toHaveBeenCalledWith("neon-1", {
      active_time_seconds: 0,
      compute_time_seconds: 3_600_000,
      written_data_bytes: 0,
      data_transfer_bytes: 100 * 1024 ** 3,
      logical_size_bytes: 10 * 1024 ** 3,
    });
    expect(c.added).toEqual([
      { kind: "neon-project", id: "neon-1", name: "trail-map", step: "database" },
      { kind: "neon-branch", id: "b1", name: "staging", step: "database", projectId: "neon-1" },
    ]);
    expect(db.project.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { neonOrgId: "org-1", neonProjectIds: { push: "neon-1" } } });
    expect(vi.mocked(logAuditEvent).mock.calls.map((x) => x[0].action)).toEqual(["infra.neon.project.create", "infra.neon.quota"]);
  });

  it("exposes the agreed quota defaults", () => {
    expect(NEON_DEFAULT_QUOTA.compute_time_seconds).toBe(1000 * 3600);
    expect(NEON_DEFAULT_QUOTA.data_transfer_bytes).toBe(100 * 1024 ** 3);
    expect(NEON_DEFAULT_QUOTA.logical_size_bytes).toBe(10 * 1024 ** 3);
    expect(NEON_DEFAULT_QUOTA.active_time_seconds).toBe(0);
    expect(NEON_DEFAULT_QUOTA.written_data_bytes).toBe(0);
  });

  it("is idempotent: a retry reuses the recorded project and an existing staging branch", async () => {
    vi.mocked(neon.listBranches).mockResolvedValue([{ id: "b1", name: "staging", parentId: null, createdAt: null, default: false }]);
    const c = ctx(options, { resources: [{ kind: "neon-project", id: "neon-1", name: "trail-map", step: "database" }] });
    await STEP_FUNCTIONS.database(c);
    expect(neon.createProject).not.toHaveBeenCalled();
    expect(neon.createBranch).not.toHaveBeenCalled();
    expect(neon.setProjectQuota).toHaveBeenCalledTimes(1);
  });

  it("skips the staging branch when not chosen", async () => {
    vi.mocked(neon.createProject).mockResolvedValue({ projectId: "neon-1", operations: [] });
    const out = await STEP_FUNCTIONS.database(ctx({ database: { ...options.database, stagingBranch: false } }));
    expect(out.message).toBe("Production branch, 1,000 CU-hour limit");
    expect(neon.listBranches).not.toHaveBeenCalled();
  });

  it("fails when Neon returns no project id", async () => {
    vi.mocked(neon.createProject).mockResolvedValue({ projectId: null, operations: [] });
    await expect(STEP_FUNCTIONS.database(ctx(options))).rejects.toThrow("didn't return the new database");
  });

  it("propagates a failed Neon operation", async () => {
    vi.mocked(neon.createProject).mockResolvedValue({ projectId: "neon-1", operations: [{ id: "op" }] });
    vi.mocked(neon.pollOperations).mockRejectedValue(new neon.NeonOperationError("failed"));
    await expect(STEP_FUNCTIONS.database(ctx(options))).rejects.toBeInstanceOf(neon.NeonOperationError);
  });

  it("refuses a protected Neon project", async () => {
    const guard = await import("~/lib/infra/guard.server");
    vi.spyOn(guard, "assertNeonProjectMutable").mockImplementation(() => {
      throw new guard.ProtectedResourceError("neon-1");
    });
    vi.mocked(neon.createProject).mockResolvedValue({ projectId: "neon-1", operations: [] });
    await expect(STEP_FUNCTIONS.database(ctx(options))).rejects.toBeInstanceOf(guard.ProtectedResourceError);
    expect(neon.setProjectQuota).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("is skipped when not selected", async () => {
    expect(await STEP_FUNCTIONS.database(ctx())).toEqual({ status: "skipped", message: "Not selected" });
  });
});

describe("app step", () => {
  const options = { app: { orgSlug: "trail", name: "trail-map", size: "shared-1x-1gb" as const } };

  it("creates the app with an idempotency key, allocates both addresses and links the org", async () => {
    vi.mocked(fly.lookupApp).mockResolvedValue({ exists: false });
    const c = ctx(options);
    const out = await STEP_FUNCTIONS.app(c);
    expect(out).toEqual({ status: "done", message: "trail-map.fly.dev" });
    expect(fly.createApp).toHaveBeenCalledWith("FlyV1 org-token", "trail", "trail-map", "dali-os-setup-run1-trail-map");
    expect(fly.allocateIp).toHaveBeenNthCalledWith(1, "FlyV1 org-token", "trail-map", "shared_v4");
    expect(fly.allocateIp).toHaveBeenNthCalledWith(2, "FlyV1 org-token", "trail-map", "v6");
    expect(c.added).toEqual([{ kind: "fly-app", id: "trail-map", name: "trail-map", step: "app" }]);
    expect(db.project.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { flyOrgSlug: "trail", flyWholeOrg: true, flyAppNames: { push: "trail-map" } },
    });
    expect(vi.mocked(logAuditEvent).mock.calls[0][0].action).toBe("infra.fly.app.create");
  });

  it("does not claim the whole org when other projects already use it", async () => {
    vi.mocked(fly.lookupApp).mockResolvedValue({ exists: false });
    db.project.count.mockResolvedValue(2);
    await STEP_FUNCTIONS.app(ctx(options));
    expect(db.project.update.mock.calls[0][0].data.flyWholeOrg).toBe(false);
  });

  it("makes the machine here when the connect step is off", async () => {
    vi.mocked(fly.lookupApp).mockResolvedValue({ exists: false });
    vi.mocked(fly.listMachines).mockResolvedValue([]);
    await STEP_FUNCTIONS.app(ctx({ ...options, connect: false }));
    expect(fly.createPlaceholderMachine).toHaveBeenCalledWith("FlyV1 org-token", "trail-map", {
      region: "iad",
      cpus: 1,
      memoryMb: 1024,
      minSecretsVersion: null,
    });
  });

  it("leaves the machine to the connect step when connect is on", async () => {
    vi.mocked(fly.lookupApp).mockResolvedValue({ exists: false });
    await STEP_FUNCTIONS.app(ctx(options));
    expect(fly.createPlaceholderMachine).not.toHaveBeenCalled();
  });

  it("fails when the name is already used by an app this run did not create", async () => {
    vi.mocked(fly.lookupApp).mockResolvedValue({ exists: true, visible: false, orgSlug: null });
    await expect(STEP_FUNCTIONS.app(ctx(options))).rejects.toThrow("Another Fly app already uses the name trail-map");
    expect(fly.createApp).not.toHaveBeenCalled();
  });

  it("reuses the app this run already created", async () => {
    const c = ctx(options, { resources: [{ kind: "fly-app", id: "trail-map", name: "trail-map", step: "app" }] });
    await STEP_FUNCTIONS.app(c);
    expect(fly.lookupApp).not.toHaveBeenCalled();
    expect(fly.createApp).not.toHaveBeenCalled();
    expect(fly.allocateIp).toHaveBeenCalledTimes(2);
  });

  it("ignores an address that is already allocated but fails on other address errors", async () => {
    vi.mocked(fly.lookupApp).mockResolvedValue({ exists: false });
    vi.mocked(fly.allocateIp).mockRejectedValueOnce(new fly.FlyApiError(422, "already allocated"));
    await expect(STEP_FUNCTIONS.app(ctx(options))).resolves.toMatchObject({ status: "done" });
    vi.mocked(fly.allocateIp).mockReset().mockRejectedValue(new fly.FlyApiError(422, "no capacity for ip_assignments"));
    await expect(STEP_FUNCTIONS.app(ctx(options, { resources: [{ kind: "fly-app", id: "trail-map", name: "trail-map", step: "app" }] }))).rejects.toBeInstanceOf(fly.FlyApiError);
  });

  it("refuses protected app names", async () => {
    await expect(STEP_FUNCTIONS.app(ctx({ app: { ...options.app, name: "dali-api-prod" } }))).rejects.toThrow("protected platform resource");
    expect(fly.createApp).not.toHaveBeenCalled();
  });

  it("refuses a project already linked to another org", async () => {
    db.project.findUnique.mockResolvedValue({ ...baseProject, flyOrgSlug: "other" });
    await expect(STEP_FUNCTIONS.app(ctx(options))).rejects.toThrow("already linked to the Fly org other");
  });

  it("needs a stored org token", async () => {
    vi.mocked(getFlyWriteTokenForOrg).mockResolvedValue(null);
    vi.mocked(fly.lookupApp).mockResolvedValue({ exists: false });
    await expect(STEP_FUNCTIONS.app(ctx(options))).rejects.toThrow("no Fly token for trail");
  });
});

describe("repo step", () => {
  const options = { repo: { template: "react-template", name: "trail-map", teamAccess: true } };

  it("creates from the template, records it and links the repo URL", async () => {
    vi.mocked(gh.repoExists).mockResolvedValue(false);
    vi.mocked(gh.waitForRepoContent).mockResolvedValue(true);
    const c = ctx(options);
    const out = await STEP_FUNCTIONS.repo(c);
    expect(gh.createRepo).toHaveBeenCalledWith("trail-map", "react-template");
    expect(out).toMatchObject({ status: "done", message: "dali-lab/trail-map from react-template" });
    expect(c.added).toEqual([{ kind: "github-repo", id: "trail-map", name: "dali-lab/trail-map", step: "repo" }]);
    expect(db.project.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { repoUrls: { push: "https://github.com/dali-lab/trail-map" } } });
    expect(vi.mocked(logAuditEvent).mock.calls[0][0].action).toBe("infra.github.repo.create");
  });

  it("passes no template for an empty repo", async () => {
    vi.mocked(gh.repoExists).mockResolvedValue(false);
    vi.mocked(gh.waitForRepoContent).mockResolvedValue(true);
    const out = await STEP_FUNCTIONS.repo(ctx({ repo: { ...options.repo, template: "" } }));
    expect(gh.createRepo).toHaveBeenCalledWith("trail-map", null);
    expect(out.message).toBe("dali-lab/trail-map, empty");
  });

  it("fails when a repository with that name exists and this run did not make it", async () => {
    vi.mocked(gh.repoExists).mockResolvedValue(true);
    await expect(STEP_FUNCTIONS.repo(ctx(options))).rejects.toThrow("already exists");
    expect(gh.createRepo).not.toHaveBeenCalled();
  });

  it("is idempotent on retry and does not duplicate the URL", async () => {
    vi.mocked(gh.waitForRepoContent).mockResolvedValue(true);
    db.project.findUnique.mockResolvedValue({ ...baseProject, repoUrls: ["https://github.com/dali-lab/trail-map"] });
    await STEP_FUNCTIONS.repo(ctx(options, { resources: [{ kind: "github-repo", id: "trail-map", name: "dali-lab/trail-map", step: "repo" }] }));
    expect(gh.createRepo).not.toHaveBeenCalled();
    expect(db.project.update).not.toHaveBeenCalled();
  });

  it("fails plainly when GitHub is still copying the template", async () => {
    vi.mocked(gh.repoExists).mockResolvedValue(false);
    vi.mocked(gh.waitForRepoContent).mockResolvedValue(false);
    await expect(STEP_FUNCTIONS.repo(ctx(options))).rejects.toThrow("still copying the template");
  });
});

describe("connect step", () => {
  const full = {
    app: { orgSlug: "trail", name: "trail-map", size: "shared-1x-1gb" as const },
    repo: { template: "t", name: "trail-map", teamAccess: true },
  };
  const neonRes: SetupResource = { kind: "neon-project", id: "neon-1", name: "trail-map", step: "database" };

  it("sets DATABASE_URL, then creates the machine pinned to that secrets version, then stores the deploy token", async () => {
    const order: string[] = [];
    vi.mocked(neon.getConnectionUri).mockResolvedValue("postgres://u:p@h/db");
    vi.mocked(fly.setSecret).mockImplementation(async () => (order.push("secret"), 7));
    vi.mocked(fly.listMachines).mockResolvedValue([]);
    vi.mocked(fly.createPlaceholderMachine).mockImplementation(async () => void order.push("machine"));
    vi.mocked(fly.mintDeployToken).mockResolvedValue("FlyV1 fm2_deploy");
    vi.mocked(gh.setActionsSecret).mockImplementation(async () => void order.push("repo-secret"));
    const out = await STEP_FUNCTIONS.connect(ctx(full, { resources: [neonRes] }));
    expect(order).toEqual(["secret", "machine", "repo-secret"]);
    expect(fly.setSecret).toHaveBeenCalledWith("FlyV1 org-token", "trail-map", "DATABASE_URL", "postgres://u:p@h/db");
    expect(fly.createPlaceholderMachine).toHaveBeenCalledWith("FlyV1 org-token", "trail-map", expect.objectContaining({ minSecretsVersion: 7 }));
    expect(gh.setActionsSecret).toHaveBeenCalledWith("trail-map", "FLY_API_TOKEN", "FlyV1 fm2_deploy");
    expect(out).toEqual({ status: "done", message: "DATABASE_URL on the app, deploy token on the repo" });
  });

  it("never writes the connection string or tokens to the audit log", async () => {
    vi.mocked(neon.getConnectionUri).mockResolvedValue("postgres://u:secret@h/db");
    vi.mocked(fly.setSecret).mockResolvedValue(1);
    vi.mocked(fly.listMachines).mockResolvedValue([{ id: "m" } as never]);
    vi.mocked(fly.mintDeployToken).mockResolvedValue("FlyV1 fm2_deploy");
    await STEP_FUNCTIONS.connect(ctx(full, { resources: [neonRes] }));
    expect(JSON.stringify(vi.mocked(logAuditEvent).mock.calls)).not.toMatch(/secret|fm2_deploy|postgres:/);
  });

  it("uses a database the project already had", async () => {
    db.project.findUnique.mockResolvedValue({ ...baseProject, flyOrgSlug: "trail", flyAppNames: ["trail-map"], neonProjectIds: ["old-neon"] });
    vi.mocked(neon.getConnectionUri).mockResolvedValue("postgres://x");
    vi.mocked(fly.setSecret).mockResolvedValue(2);
    vi.mocked(fly.listMachines).mockResolvedValue([]);
    await STEP_FUNCTIONS.connect(ctx({ app: full.app }));
    expect(neon.getConnectionUri).toHaveBeenCalledWith("old-neon");
  });

  it("does not create a second machine", async () => {
    vi.mocked(neon.getConnectionUri).mockResolvedValue("postgres://x");
    vi.mocked(fly.setSecret).mockResolvedValue(2);
    vi.mocked(fly.listMachines).mockResolvedValue([{ id: "m1" } as never]);
    vi.mocked(fly.mintDeployToken).mockResolvedValue("t");
    await STEP_FUNCTIONS.connect(ctx(full, { resources: [neonRes] }));
    expect(fly.createPlaceholderMachine).not.toHaveBeenCalled();
  });

  const linked = { ...baseProject, flyOrgSlug: "trail", flyAppNames: ["trail-map"], neonProjectIds: ["old-neon"] };
  const nothingWritten = () => {
    expect(neon.getConnectionUri).not.toHaveBeenCalled();
    expect(fly.setSecret).not.toHaveBeenCalled();
    expect(fly.mintDeployToken).not.toHaveBeenCalled();
    expect(gh.setActionsSecret).not.toHaveBeenCalled();
  };

  it("refuses a protected Neon project before reading its connection string", async () => {
    const guard = await import("~/lib/infra/guard.server");
    vi.spyOn(guard, "assertNeonProjectMutable").mockImplementation((id) => {
      if (id === "old-neon") throw new guard.ProtectedResourceError(id);
    });
    db.project.findUnique.mockResolvedValue(linked);
    await expect(STEP_FUNCTIONS.connect(ctx({ app: full.app }))).rejects.toBeInstanceOf(guard.ProtectedResourceError);
    nothingWritten();
    vi.restoreAllMocks();
  });

  it("refuses a protected Fly app", async () => {
    const guard = await import("~/lib/infra/guard.server");
    db.project.findUnique.mockResolvedValue({ ...linked, flyAppNames: ["dali-api-prod"] });
    await expect(STEP_FUNCTIONS.connect(ctx({}))).rejects.toBeInstanceOf(guard.ProtectedResourceError);
    nothingWritten();
  });

  it("refuses a database or app that another project also has", async () => {
    db.project.findUnique.mockResolvedValue(linked);
    db.project.findFirst.mockResolvedValue({ name: "Atlas", neonProjectIds: ["old-neon"], flyAppNames: [] });
    await expect(STEP_FUNCTIONS.connect(ctx({}))).rejects.toThrow("Atlas already has old-neon.");
    expect(db.project.findFirst.mock.calls[0][0].where.id).toEqual({ not: "p1" });
    nothingWritten();
  });

  it("only writes a deploy token to a repo in the lab's GitHub org", async () => {
    db.project.findUnique.mockResolvedValue({ ...linked, neonProjectIds: [], repoUrls: ["https://github.com/someone-else/app", "https://github.com/dali-lab/trail-map"] });
    vi.mocked(fly.mintDeployToken).mockResolvedValue("t");
    await STEP_FUNCTIONS.connect(ctx({}));
    expect(gh.setActionsSecret).toHaveBeenCalledWith("trail-map", "FLY_API_TOKEN", "t");
  });

  it("audits what it connected, without the secrets", async () => {
    db.project.findUnique.mockResolvedValue({ ...linked, repoUrls: ["https://github.com/dali-lab/trail-map"] });
    vi.mocked(neon.getConnectionUri).mockResolvedValue("postgres://u:secret@h/db");
    vi.mocked(fly.setSecret).mockResolvedValue(1);
    vi.mocked(fly.mintDeployToken).mockResolvedValue("FlyV1 fm2_deploy");
    await STEP_FUNCTIONS.connect(ctx({}));
    expect(logAuditEvent).toHaveBeenCalledTimes(1);
    expect(logAuditEvent).toHaveBeenCalledWith({
      action: "infra.setup.connect",
      userId: "u1",
      targetId: "trail-map",
      metadata: { projectId: "p1", runId: "run1", orgSlug: "trail", neonProjectId: "old-neon", repo: "trail-map" },
    });
  });

  it("is skipped when connect is off or there is nothing to connect", async () => {
    expect(await STEP_FUNCTIONS.connect(ctx({}, { options: { connect: false } as SetupOptions }))).toEqual({ status: "skipped", message: "Not selected" });
    expect(await STEP_FUNCTIONS.connect(ctx({ repo: full.repo }))).toEqual({ status: "skipped", message: "Nothing to connect" });
  });

  it("surfaces a failed repo secret write", async () => {
    vi.mocked(neon.getConnectionUri).mockResolvedValue("postgres://x");
    vi.mocked(fly.setSecret).mockResolvedValue(2);
    vi.mocked(fly.listMachines).mockResolvedValue([{ id: "m" } as never]);
    vi.mocked(fly.mintDeployToken).mockResolvedValue("t");
    vi.mocked(gh.setActionsSecret).mockRejectedValue(new Error("Secrets"));
    await expect(STEP_FUNCTIONS.connect(ctx(full, { resources: [neonRes] }))).rejects.toThrow("Secrets");
  });
});

describe("deploy files step", () => {
  const options = { app: { orgSlug: "trail", name: "trail-map", size: "shared-1x-1gb" as const }, repo: { template: "t", name: "trail-map", teamAccess: true } };

  it("commits both files when the template lacks them", async () => {
    vi.mocked(gh.fileExists).mockResolvedValue(false);
    const out = await STEP_FUNCTIONS.deployFiles(ctx(options));
    expect(vi.mocked(gh.putFile).mock.calls.map((c) => c[1])).toEqual(["fly.toml", ".github/workflows/fly-deploy.yml"]);
    expect(vi.mocked(gh.putFile).mock.calls[0][2]).toContain('app = "trail-map"');
    expect(out.message).toBe("fly.toml and the deploy workflow added");
  });

  it("only adds what is missing", async () => {
    vi.mocked(gh.fileExists).mockImplementation(async (_r, path) => path === "fly.toml");
    const out = await STEP_FUNCTIONS.deployFiles(ctx(options));
    expect(vi.mocked(gh.putFile).mock.calls.map((c) => c[1])).toEqual([".github/workflows/fly-deploy.yml"]);
    expect(out.message).toBe("the deploy workflow added");
  });

  it("adds nothing when the template has both", async () => {
    vi.mocked(gh.fileExists).mockResolvedValue(true);
    const out = await STEP_FUNCTIONS.deployFiles(ctx(options));
    expect(gh.putFile).not.toHaveBeenCalled();
    expect(out.message).toBe("The template already has them");
  });

  it("is skipped without a repo or app", async () => {
    expect(await STEP_FUNCTIONS.deployFiles(ctx({ repo: options.repo }))).toMatchObject({ status: "skipped" });
  });
});

describe("team step", () => {
  const options = { repo: { template: "t", name: "trail-map", teamAccess: true }, app: { orgSlug: "trail", name: "trail-map", size: "shared-1x-1gb" as const } };
  const okReport = { status: "ok", slug: "trail-map", teamCreated: true, membersEnsured: 2, membersPending: 0, missingHandles: [], memberErrors: [], repos: [], message: "", projectId: "p1", projectName: "x" } as never;

  it("syncs the GitHub team, makes the Vaultwarden group and lists Fly invites", async () => {
    vi.mocked(syncProjectTeam).mockResolvedValue(okReport);
    const out = await STEP_FUNCTIONS.team(ctx(options));
    expect(db.project.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { githubTeamSlug: "trail-map" } });
    expect(createProjectVaultGroup).toHaveBeenCalledWith("p1");
    expect(out).toEqual({ status: "done", message: "GitHub team trail-map · Vaultwarden group made · Fly invites on the infra page" });
  });

  it("keeps an existing team slug", async () => {
    db.project.findUnique.mockResolvedValue({ ...baseProject, githubTeamSlug: "existing", vaultwardenGroupId: "g1" });
    vi.mocked(syncProjectTeam).mockResolvedValue(okReport);
    const out = await STEP_FUNCTIONS.team(ctx(options));
    expect(db.project.update).not.toHaveBeenCalled();
    expect(createProjectVaultGroup).not.toHaveBeenCalled();
    expect(out.message).toContain("Vaultwarden group already linked");
  });

  it("reports a partly done step with what worked and what did not", async () => {
    vi.mocked(syncProjectTeam).mockResolvedValue({
      ...(okReport as object),
      status: "error",
      memberErrors: [{ handle: "ada", message: "no_2fa" }],
      repos: [{ repo: "dali-lab/trail-map", status: "granted" }],
      message: "raw",
    } as never);
    const err = await STEP_FUNCTIONS.team(ctx(options)).catch((e) => e);
    expect(err).toBeInstanceOf(PartialStepError);
    expect(err.message).toBe("1 person couldn't be added to the GitHub team.");
    expect(err.done).toBe("Vaultwarden group made · Fly invites on the infra page");
  });

  it("reports a team that could not be made", async () => {
    vi.mocked(syncProjectTeam).mockResolvedValue({ ...(okReport as object), status: "error", teamCreated: false, membersEnsured: 0 } as never);
    await expect(STEP_FUNCTIONS.team(ctx(options))).rejects.toThrow("The GitHub team couldn't be made.");
  });

  it("reports a Vaultwarden failure without raw text", async () => {
    vi.mocked(syncProjectTeam).mockResolvedValue(okReport);
    vi.mocked(createProjectVaultGroup).mockRejectedValue(new Error("ORG_GROUPS_ENABLED secret detail"));
    const err = await STEP_FUNCTIONS.team(ctx(options)).catch((e) => e);
    expect(err.message).toBe("The Vaultwarden group couldn't be made.");
  });

  it("skips GitHub when team access is off and Vaultwarden when it is not configured", async () => {
    vi.mocked(vaultwardenConfigured).mockReturnValue(false);
    const out = await STEP_FUNCTIONS.team(ctx({ repo: { ...options.repo, teamAccess: false } }));
    expect(syncProjectTeam).not.toHaveBeenCalled();
    expect(out).toEqual({ status: "skipped", message: "Nothing to set up" });
  });
});

describe("first deploy step", () => {
  const options = { app: { orgSlug: "trail", name: "trail-map", size: "shared-1x-1gb" as const }, repo: { template: "t", name: "trail-map", teamAccess: true } };
  const run = (over: object) => ({ status: "completed", conclusion: "success", htmlUrl: "https://github.com/run/1", createdAt: "2026-12-05T11:59:00Z", ...over });

  it("is done with a link to the site when the deploy succeeded", async () => {
    vi.mocked(gh.latestDeployRun).mockResolvedValue(run({}));
    expect(await STEP_FUNCTIONS.firstDeploy(ctx(options))).toEqual({
      status: "done",
      message: "trail-map.fly.dev is live",
      link: { label: "Open site ↗", href: "https://trail-map.fly.dev" },
    });
  });

  it("keeps running while GitHub Actions is working", async () => {
    vi.mocked(gh.latestDeployRun).mockResolvedValue(run({ status: "in_progress", conclusion: null }));
    expect(await STEP_FUNCTIONS.firstDeploy(ctx(options))).toEqual({
      status: "running",
      message: "Running in GitHub Actions",
      link: { label: "View run ↗", href: "https://github.com/run/1" },
    });
  });

  it("fails with a link to the run when the deploy failed", async () => {
    vi.mocked(gh.latestDeployRun).mockResolvedValue(run({ conclusion: "failure" }));
    const err = await STEP_FUNCTIONS.firstDeploy(ctx(options)).catch((e) => e);
    expect(err.message).toContain("first deploy didn't succeed");
    expect(err.link).toEqual({ label: "View run ↗", href: "https://github.com/run/1" });
  });

  it("waits, then asks for a deploy, when no run exists yet", async () => {
    vi.mocked(gh.latestDeployRun).mockResolvedValue(null);
    const c = ctx(options, { now: new Date(NOW.getTime() + 2 * 60_000) });
    expect(await STEP_FUNCTIONS.firstDeploy(c)).toEqual({ status: "running", message: "Waiting for GitHub Actions" });
    expect(gh.dispatchDeploy).toHaveBeenCalledWith("trail-map");
  });

  it("gives up after ten minutes with nothing running", async () => {
    vi.mocked(gh.latestDeployRun).mockResolvedValue(null);
    const c = ctx(options, { now: new Date(NOW.getTime() + 11 * 60_000) });
    expect(await STEP_FUNCTIONS.firstDeploy(c)).toEqual({ status: "skipped", message: "No deploy has started yet. A push to main starts one." });
  });

  it("on retry starts a new deploy and ignores the failed run", async () => {
    vi.mocked(gh.latestDeployRun).mockResolvedValue(run({ conclusion: "failure", createdAt: "2026-12-05T10:00:00Z" }));
    const out = await STEP_FUNCTIONS.firstDeploy(ctx(options, { redeploy: true }));
    expect(gh.dispatchDeploy).toHaveBeenCalledWith("trail-map");
    expect(out.status).toBe("running");
  });

  it("does not call GitHub again within the check interval", async () => {
    const c = ctx(options);
    c.state = { status: "running", startedAt: NOW.toISOString(), checkedAt: new Date(NOW.getTime() - 2000).toISOString(), message: "Running in GitHub Actions" };
    expect(await STEP_FUNCTIONS.firstDeploy(c)).toMatchObject({ status: "running" });
    expect(gh.latestDeployRun).not.toHaveBeenCalled();
  });

  it("is skipped without a repo and an app", async () => {
    expect(await STEP_FUNCTIONS.firstDeploy(ctx({ app: options.app }))).toMatchObject({ status: "skipped" });
  });
});
