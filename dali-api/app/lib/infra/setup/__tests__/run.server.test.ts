import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown> & { id: string };
const rows = vi.hoisted(() => ({ runs: [] as Record<string, unknown>[], seq: 0 }));

function matches(row: Record<string, unknown>, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([k, cond]) => {
    if (k === "OR") return (cond as Record<string, unknown>[]).some((c) => matches(row, c));
    const v = row[k];
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as Record<string, unknown>;
      if ("in" in c) return (c.in as unknown[]).includes(v);
      if ("lt" in c) return v != null && (v as Date) < (c.lt as Date);
      return false;
    }
    return v === cond;
  });
}

const db = vi.hoisted(() => ({
  infraSetupRun: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.runs.find((r) => r.id === where.id) ?? null),
    findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) =>
      [...rows.runs].reverse().find((r) => matches(r, where)) ?? null),
    findMany: vi.fn(async ({ where, take }: { where?: Record<string, unknown>; take?: number }) =>
      rows.runs.filter((r) => matches(r, where)).slice(0, take)),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `run${++rows.seq}`, cancelRequested: false, leaseUntil: null, finishedAt: null, createdAt: new Date(), updatedAt: new Date(), resources: [], ...data };
      rows.runs.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = rows.runs.find((r) => r.id === where.id)!;
      Object.assign(row, JSON.parse(JSON.stringify(data, (_k, v) => v), (k, v) => (k === "leaseUntil" || k === "finishedAt") && typeof v === "string" ? new Date(v) : v), { updatedAt: new Date() });
      if ("leaseUntil" in data) row.leaseUntil = data.leaseUntil;
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const hit = rows.runs.filter((r) => matches(r, where));
      for (const r of hit) Object.assign(r, data, { updatedAt: new Date() });
      return { count: hit.length };
    }),
  },
  project: { findUnique: vi.fn(), update: vi.fn() },
  user: { findUnique: vi.fn(async () => ({ firstName: "Ada", lastName: "Lovelace" })) },
  projectAssignment: { findMany: vi.fn(async () => [{ user: { email: "ada@example.edu" } }, { user: { email: "grace@example.edu" } }]) },
}));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/log.server", () => ({ logError: vi.fn() }));
vi.mock("~/lib/env.server", () => ({ getEnv: () => ({}) }));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(async () => ({ id: "t1" })) }));
vi.mock("~/jobs/infra-snapshot.server", () => ({ refreshProjectInfra: vi.fn(async () => undefined) }));
vi.mock("~/lib/infra/project-infra.server", () => ({ getFlyWriteTokenForOrg: vi.fn(async () => "FlyV1 t") }));
vi.mock("~/lib/infra/fly.server", async (orig) => ({ ...(await orig<typeof import("~/lib/infra/fly.server")>()), destroyApp: vi.fn() }));
vi.mock("~/lib/infra/neon.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/infra/neon.server")>()),
  deleteProject: vi.fn(),
  deleteBranch: vi.fn(async () => []),
  pollOperations: vi.fn(),
}));
vi.mock("../github.server", () => ({ deleteRepo: vi.fn(), githubOrg: () => "dali-lab" }));
vi.mock("../steps.server", async () => {
  const { SetupStepError } = await import("../errors.server");
  class PartialStepError extends SetupStepError {
    done: string;
    constructor(done: string, message: string) {
      super(message);
      this.done = done;
    }
  }
  const fn = () => vi.fn();
  return {
    PartialStepError,
    siteUrl: (a: string) => `https://${a}.fly.dev`,
    STEP_FUNCTIONS: { database: fn(), app: fn(), repo: fn(), connect: fn(), deployFiles: fn(), team: fn(), firstDeploy: fn() },
  };
});

import { logAuditEvent } from "~/lib/audit";
import * as fly from "~/lib/infra/fly.server";
import * as neon from "~/lib/infra/neon.server";
import { deleteRepo } from "../github.server";
import { FlyApiError } from "~/lib/infra/fly.server";
import { STEP_FUNCTIONS } from "../steps.server";
import {
  LEASE_MS,
  SetupConflictError,
  cancelRun,
  executeRun,
  getRunView,
  initialSteps,
  refreshRun,
  removeCreated,
  resumeRun,
  resumeStaleRuns,
  retryStep,
  runStatusFor,
  skipStep,
  startSetupRun,
} from "../run.server";
import { SETUP_STEP_KEYS, type SetupOptions, type SetupStepKey } from "../types";

const steps = STEP_FUNCTIONS as unknown as Record<SetupStepKey, ReturnType<typeof vi.fn>>;
const full: SetupOptions = {
  connect: true,
  database: { orgId: "o", name: "trail-map", stagingBranch: true },
  app: { orgSlug: "trail", name: "trail-map", size: "shared-1x-1gb" },
  repo: { template: "t", name: "trail-map", teamAccess: true },
};
const actor = { userId: "u1" };
const run = (id: string) => rows.runs.find((r) => r.id === id) as Record<string, any>;
const statuses = (id: string) => Object.fromEntries(SETUP_STEP_KEYS.map((k) => [k, run(id).steps[k].status]));

beforeEach(() => {
  rows.runs.length = 0;
  rows.seq = 0;
  vi.clearAllMocks();
  for (const k of SETUP_STEP_KEYS) steps[k].mockReset().mockResolvedValue({ status: "done", message: `${k} ok` });
  db.project.findUnique.mockResolvedValue({ name: "Trail Map", flyOrgSlug: null, flyAppNames: ["trail-map"], neonProjectIds: [], repoUrls: [] });
});

async function start(options = full) {
  return startSetupRun({ projectId: "p1", userId: "u1", options });
}

describe("startSetupRun", () => {
  it("creates a running run, marks unselected parts skipped and audits the start", async () => {
    const id = await start({ connect: false, app: full.app });
    expect(run(id).status).toBe("running");
    expect(statuses(id)).toMatchObject({ database: "skipped", app: "not_started", repo: "skipped", connect: "skipped" });
    expect(vi.mocked(logAuditEvent).mock.calls[0][0]).toMatchObject({ action: "infra.setup.start", targetId: id, userId: "u1" });
  });

  it("needs at least one part", async () => {
    await expect(start({ connect: true })).rejects.toThrow("Nothing is selected to set up");
  });

  it("refuses a second run while one is running", async () => {
    await start();
    await expect(start()).rejects.toThrow("already running");
  });

  it("refuses to start over an unfinished run that left resources behind", async () => {
    const id = await start();
    Object.assign(run(id), { status: "cancelled", resources: [{ kind: "fly-app", id: "a", name: "a", step: "app" }] });
    await expect(start()).rejects.toThrow("earlier setup left things behind");
  });

  it("allows a new run after a failed one that left nothing", async () => {
    const id = await start();
    Object.assign(run(id), { status: "failed" });
    await expect(start()).resolves.toBeTruthy();
  });

  it("refuses an org that differs from the project's linked org", async () => {
    db.project.findUnique.mockResolvedValue({ id: "p1", name: "Trail Map", flyOrgSlug: "other" });
    await expect(start()).rejects.toBeInstanceOf(SetupConflictError);
  });

  it("refuses an unknown project", async () => {
    db.project.findUnique.mockResolvedValue(null);
    await expect(start()).rejects.toThrow("doesn't exist");
  });
});

describe("executeRun", () => {
  it("runs every step in order and finishes", async () => {
    const order: string[] = [];
    for (const k of SETUP_STEP_KEYS) steps[k].mockImplementation(async () => (order.push(k), { status: "done", message: `${k} ok` }));
    const id = await start();
    await executeRun(id);
    expect(order).toEqual([...SETUP_STEP_KEYS]);
    expect(run(id).status).toBe("finished");
    expect(run(id).finishedAt).toBeTruthy();
    expect(run(id).leaseUntil).toBeNull();
    expect(run(id).steps.database).toMatchObject({ status: "done", message: "database ok" });
  });

  it("does not run steps that were not selected", async () => {
    const id = await start({ connect: false, app: full.app });
    await executeRun(id);
    expect(steps.database).not.toHaveBeenCalled();
    expect(steps.repo).not.toHaveBeenCalled();
    expect(steps.app).toHaveBeenCalled();
  });

  it("stops at a failed step with a plain message and marks the run failed", async () => {
    steps.repo.mockRejectedValue(new FlyApiError(422, 'Fly API 422: {"error":"name_taken"}'));
    const id = await start();
    await executeRun(id);
    expect(run(id).status).toBe("failed");
    expect(statuses(id)).toMatchObject({ database: "done", app: "done", repo: "failed", connect: "not_started" });
    expect(run(id).steps.repo.error).toBe("Another Fly app already uses the name trail-map, so setup needs a different name.");
    expect(JSON.stringify(run(id).steps)).not.toContain("422");
    expect(steps.connect).not.toHaveBeenCalled();
  });

  it("keeps the done part of a partly done step", async () => {
    const { PartialStepError } = await import("../steps.server");
    steps.team.mockRejectedValue(new PartialStepError("Vaultwarden group made", "The GitHub team couldn't be made."));
    const id = await start();
    await executeRun(id);
    expect(run(id).steps.team).toMatchObject({ status: "failed", message: "Vaultwarden group made", error: "The GitHub team couldn't be made." });
  });

  it("stays running while the first deploy is still going", async () => {
    steps.firstDeploy.mockResolvedValue({ status: "running", message: "Running in GitHub Actions", link: { label: "View run ↗", href: "u" } });
    const id = await start();
    await executeRun(id);
    expect(run(id).status).toBe("running");
    expect(run(id).steps.firstDeploy).toMatchObject({ status: "running", link: { href: "u" } });
    expect(run(id).leaseUntil).toBeNull();
  });

  it("does nothing when another worker holds the lease", async () => {
    const id = await start();
    run(id).leaseUntil = new Date(Date.now() + 60_000);
    await executeRun(id);
    expect(steps.database).not.toHaveBeenCalled();
  });

  it("takes over an expired lease", async () => {
    const id = await start();
    run(id).leaseUntil = new Date(Date.now() - 1000);
    await executeRun(id);
    expect(run(id).status).toBe("finished");
  });

  it("claims a lease no longer than the limit", async () => {
    const id = await start();
    let seen = 0;
    steps.database.mockImplementation(async () => {
      seen = (run(id).leaseUntil as Date).getTime() - Date.now();
      return { status: "done" };
    });
    await executeRun(id);
    expect(seen).toBeLessThanOrEqual(LEASE_MS);
    expect(seen).toBeGreaterThan(LEASE_MS - 5000);
  });

  it("honours a cancel request between steps and can be resumed", async () => {
    const id = await start();
    steps.app.mockImplementation(async () => {
      run(id).cancelRequested = true;
      return { status: "done" };
    });
    await executeRun(id);
    expect(run(id).status).toBe("cancelled");
    expect(run(id).cancelRequested).toBe(false);
    expect(statuses(id)).toMatchObject({ database: "done", app: "done", repo: "not_started" });
    expect(steps.repo).not.toHaveBeenCalled();
    await resumeRun(id, actor);
    expect(run(id).status).toBe("finished");
    expect(steps.database).toHaveBeenCalledTimes(1);
    expect(steps.repo).toHaveBeenCalledTimes(1);
  });

  it("re-runs a step that was mid-flight when a machine died", async () => {
    const id = await start();
    run(id).steps.database = { status: "done" };
    run(id).steps.app = { status: "running", startedAt: new Date().toISOString() };
    await executeRun(id);
    expect(steps.database).not.toHaveBeenCalled();
    expect(steps.app).toHaveBeenCalledTimes(1);
    expect(run(id).status).toBe("finished");
  });
});

describe("cancel, resume, retry, skip", () => {
  it("cancel stops an idle running run right away", async () => {
    const id = await start();
    await cancelRun(id, actor);
    expect(run(id).status).toBe("cancelled");
    expect(vi.mocked(logAuditEvent).mock.calls.at(-1)![0].action).toBe("infra.setup.cancel");
  });

  it("cancel only flags a run that is executing", async () => {
    const id = await start();
    run(id).leaseUntil = new Date(Date.now() + 60_000);
    await cancelRun(id, actor);
    expect(run(id)).toMatchObject({ status: "running", cancelRequested: true });
  });

  it("cannot cancel a finished run", async () => {
    const id = await start();
    run(id).status = "finished";
    await expect(cancelRun(id, actor)).rejects.toBeInstanceOf(SetupConflictError);
  });

  it("resume only applies to cancelled or failed runs and not while executing", async () => {
    const id = await start();
    await expect(resumeRun(id, actor)).rejects.toThrow("Only a cancelled or failed");
    run(id).status = "cancelled";
    run(id).leaseUntil = new Date(Date.now() + 60_000);
    await expect(resumeRun(id, actor)).rejects.toThrow("still finishing");
  });

  it("retry re-runs only the failed step and continues", async () => {
    steps.repo.mockRejectedValueOnce(new Error("boom"));
    const id = await start();
    await executeRun(id);
    expect(run(id).status).toBe("failed");
    steps.repo.mockResolvedValue({ status: "done", message: "repo ok" });
    await retryStep(id, "repo", actor);
    expect(steps.database).toHaveBeenCalledTimes(1);
    expect(steps.repo).toHaveBeenCalledTimes(2);
    expect(run(id).status).toBe("finished");
    expect(vi.mocked(logAuditEvent).mock.calls.some((c) => c[0].action === "infra.setup.retry" && (c[0].metadata as { step: string }).step === "repo")).toBe(true);
  });

  it("retry tells the first-deploy step to start a new deploy", async () => {
    steps.firstDeploy.mockRejectedValueOnce(new Error("x"));
    const id = await start();
    await executeRun(id);
    await retryStep(id, "firstDeploy", actor);
    const ctx = steps.firstDeploy.mock.calls.at(-1)![0];
    expect(ctx.redeploy).toBe(true);
  });

  it("retry and skip only apply to a failed step", async () => {
    const id = await start();
    await executeRun(id);
    await expect(retryStep(id, "repo", actor)).rejects.toThrow("hasn't failed");
    await expect(skipStep(id, "repo", actor)).rejects.toThrow("hasn't failed");
  });

  it("skip marks the step skipped and carries on", async () => {
    steps.team.mockRejectedValue(new Error("x"));
    const id = await start();
    await executeRun(id);
    await skipStep(id, "team", actor);
    expect(run(id).steps.team.status).toBe("skipped");
    expect(steps.team).toHaveBeenCalledTimes(1);
    expect(steps.firstDeploy).toHaveBeenCalled();
    expect(run(id).status).toBe("finished");
    expect(vi.mocked(logAuditEvent).mock.calls.some((c) => c[0].action === "infra.setup.skip")).toBe(true);
  });

  it("resuming a failed run retries its failed steps", async () => {
    steps.app.mockRejectedValueOnce(new Error("x"));
    const id = await start();
    await executeRun(id);
    await resumeRun(id, actor);
    expect(steps.app).toHaveBeenCalledTimes(2);
    expect(run(id).status).toBe("finished");
  });
});

describe("job resume", () => {
  it("resumes a run that stopped moving and leaves fresh ones alone", async () => {
    const stale = await start();
    run(stale).updatedAt = new Date(Date.now() - 10 * 60_000);
    run(stale).steps.database = { status: "done" };
    const fresh = await startSetupRunFor("p2");
    expect(await resumeStaleRuns()).toEqual({ resumed: 1, failures: [] });
    expect(run(stale).status).toBe("finished");
    expect(run(fresh).status).toBe("running");
  });

  it("skips runs another machine is working on", async () => {
    const id = await start();
    run(id).updatedAt = new Date(Date.now() - 10 * 60_000);
    run(id).leaseUntil = new Date(Date.now() + 60_000);
    expect(await resumeStaleRuns()).toEqual({ resumed: 0, failures: [] });
  });

  it("handles at most two runs per tick", async () => {
    for (const p of ["p1", "p2", "p3"]) {
      const id = await startSetupRunFor(p);
      run(id).updatedAt = new Date(Date.now() - 10 * 60_000);
    }
    expect((await resumeStaleRuns()).resumed).toBe(2);
  });

  it("counts a failed setup step as resumed, since the run records it", async () => {
    for (const p of ["p1", "p2"]) {
      const id = await startSetupRunFor(p);
      run(id).updatedAt = new Date(Date.now() - 10 * 60_000);
    }
    steps.database.mockRejectedValueOnce(new Error("x"));
    expect(await resumeStaleRuns()).toEqual({ resumed: 2, failures: [] });
  });

  it("returns a run that could not be resumed and keeps going", async () => {
    for (const p of ["p1", "p2"]) {
      const id = await startSetupRunFor(p);
      run(id).updatedAt = new Date(Date.now() - 10 * 60_000);
    }
    const err = new Error("db down");
    db.infraSetupRun.findUnique.mockRejectedValueOnce(err);
    const outcome = await resumeStaleRuns();
    expect(outcome.resumed).toBe(1);
    expect(outcome.failures).toEqual([{ runId: expect.any(String), error: err }]);
  });

  it("refreshRun re-checks the first deploy once everything else is done", async () => {
    steps.firstDeploy.mockResolvedValueOnce({ status: "running", message: "Running in GitHub Actions" });
    const id = await start();
    await executeRun(id);
    expect(run(id).status).toBe("running");
    steps.firstDeploy.mockResolvedValue({ status: "done", message: "live" });
    await refreshRun(id);
    expect(run(id).status).toBe("finished");
  });

  it("refreshRun leaves a run alone while earlier steps are unfinished", async () => {
    const id = await start();
    run(id).steps.firstDeploy.status = "running";
    await refreshRun(id);
    expect(steps.database).not.toHaveBeenCalled();
  });
});

async function startSetupRunFor(projectId: string) {
  return startSetupRun({ projectId, userId: "u1", options: full });
}

describe("removeCreated", () => {
  const resources = [
    { kind: "neon-project", id: "neon-1", name: "trail-map", step: "database" },
    { kind: "neon-branch", id: "br1", name: "staging", step: "database", projectId: "neon-1" },
    { kind: "fly-app", id: "trail-map", name: "trail-map", step: "app" },
    { kind: "github-repo", id: "trail-map", name: "dali-lab/trail-map", step: "repo" },
  ];

  async function cancelledWithResources() {
    const id = await start();
    await executeRun(id);
    Object.assign(run(id), { status: "cancelled", resources: JSON.parse(JSON.stringify(resources)) });
    db.project.findUnique.mockResolvedValue({ neonProjectIds: ["neon-1", "other"], flyAppNames: ["trail-map", "x"], repoUrls: ["https://github.com/dali-lab/trail-map"] });
    return id;
  }

  it("deletes every resource, unlinks the project and audits each deletion by name", async () => {
    const id = await cancelledWithResources();
    const results = await removeCreated(id, actor);
    expect(results.map((r) => [r.name, r.ok])).toEqual([
      ["dali-lab/trail-map", true],
      ["trail-map", true],
      ["staging", true],
      ["trail-map", true],
    ]);
    expect(deleteRepo).toHaveBeenCalledWith("trail-map");
    expect(fly.destroyApp).toHaveBeenCalledWith("FlyV1 t", "trail-map");
    expect(neon.deleteProject).toHaveBeenCalledWith("neon-1");
    expect(neon.deleteBranch).not.toHaveBeenCalled();
    expect(db.project.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: {
        neonProjectIds: { set: ["other"] },
        flyAppNames: { set: ["x"] },
        repoUrls: { set: [] },
      },
    });
    expect(run(id).resources).toEqual([]);
    expect(run(id).status).toBe("cancelled");
    expect(statuses(id)).toMatchObject({ database: "not_started", app: "not_started", repo: "not_started" });
    const actions = vi.mocked(logAuditEvent).mock.calls.map((c) => c[0].action);
    expect(actions).toEqual(expect.arrayContaining(["infra.github.repo.destroy", "infra.fly.destroy", "infra.neon.destroy", "infra.setup.remove"]));
    const summary = vi.mocked(logAuditEvent).mock.calls.find((c) => c[0].action === "infra.setup.remove")![0].metadata as { removed: string[] };
    expect(summary.removed).toContain("dali-lab/trail-map");
  });

  it("deletes a staging branch alone when its database was not created by the run", async () => {
    const id = await start();
    Object.assign(run(id), { status: "cancelled", resources: [resources[1]] });
    db.project.findUnique.mockResolvedValue({ neonProjectIds: ["neon-1"], flyAppNames: [], repoUrls: [] });
    await removeCreated(id, actor);
    expect(neon.deleteBranch).toHaveBeenCalledWith("neon-1", "br1");
  });

  it("goes through the protected-resource guard and keeps what it refuses to delete", async () => {
    const id = await cancelledWithResources();
    run(id).resources = [{ kind: "fly-app", id: "dali-api-prod", name: "dali-api-prod", step: "app" }];
    const results = await removeCreated(id, actor);
    expect(results).toEqual([{ name: "dali-api-prod", ok: false, error: expect.stringContaining("protected platform resource") }]);
    expect(fly.destroyApp).not.toHaveBeenCalled();
    expect(run(id).resources).toHaveLength(1);
  });

  it("reports a failed deletion in plain words and keeps the resource listed", async () => {
    const id = await cancelledWithResources();
    vi.mocked(deleteRepo).mockRejectedValue(Object.assign(new Error("Resource not accessible by integration"), { status: 403 }));
    const results = await removeCreated(id, actor);
    const repo = results.find((r) => r.name === "dali-lab/trail-map")!;
    expect(repo.ok).toBe(false);
    expect(repo.error).toBeTruthy();
    expect(repo.error).not.toContain("integration");
    expect(run(id).resources.map((r: { id: string }) => r.id)).toEqual(["trail-map"]);
  });

  it("cannot remove while setup is running or executing", async () => {
    const id = await start();
    await expect(removeCreated(id, actor)).rejects.toThrow("has to be cancelled");
  });
});

describe("views and status", () => {
  it("builds the view with the starter's name, the site and the Fly invite list", async () => {
    db.project.findUnique.mockResolvedValue({ flyOrgSlug: "trail", flyAppNames: ["trail-map"] });
    const id = await start();
    await executeRun(id);
    const view = await getRunView({ projectId: "p1" });
    expect(view).toMatchObject({
      id,
      status: "finished",
      startedByName: "Ada Lovelace",
      siteUrl: "https://trail-map.fly.dev",
      flyInvite: { orgSlug: "trail", membersUrl: "https://fly.io/dashboard/trail/team", emails: ["ada@example.edu", "grace@example.edu"] },
      executing: false,
    });
  });

  it("returns null when a project has no run", async () => {
    expect(await getRunView({ projectId: "none" })).toBeNull();
  });

  it("derives the run status from its steps", () => {
    const base = initialSteps(full);
    expect(runStatusFor(base)).toBe("running");
    expect(runStatusFor({ ...base, repo: { status: "failed" } })).toBe("failed");
    const done = Object.fromEntries(SETUP_STEP_KEYS.map((k) => [k, { status: k === "team" ? "skipped" : "done" }]));
    expect(runStatusFor(done as never)).toBe("finished");
  });
});
