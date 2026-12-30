import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { logAuditEvent, type AuditEvent } from "~/lib/audit";
import { logError } from "~/lib/log.server";
import { currentTerm } from "~/lib/roles";
import * as fly from "~/lib/infra/fly.server";
import * as neon from "~/lib/infra/neon.server";
import { flyTeamUrl } from "~/lib/infra/infra-access";
import { assertFlyAppMutable, assertNeonProjectMutable } from "~/lib/infra/guard.server";
import { getFlyWriteTokenForOrg } from "~/lib/infra/project-infra.server";
import { refreshProjectInfra } from "~/jobs/infra-snapshot.server";
import { plainSetupError, SetupStepError } from "./errors.server";
import { deleteRepo, githubOrg } from "./github.server";
import { PartialStepError, STEP_FUNCTIONS, siteUrl, type StepContext } from "./steps.server";
import {
  SETUP_STEP_KEYS,
  type SetupOptions,
  type SetupResource,
  type SetupRunStatus,
  type SetupRunView,
  type SetupStepKey,
  type SetupStepState,
} from "./types";

export const LEASE_MS = 4 * 60 * 1000;
export const STALE_AFTER_MS = 2 * 60 * 1000;
export const MAX_RUNS_PER_TICK = 2;

type Steps = Record<SetupStepKey, SetupStepState>;

type RunRow = {
  id: string;
  projectId: string;
  startedById: string | null;
  status: string;
  cancelRequested: boolean;
  options: unknown;
  steps: unknown;
  resources: unknown;
  leaseUntil: Date | null;
  createdAt: Date;
  finishedAt: Date | null;
};

export class SetupConflictError extends Error {}

const json = (v: unknown) => v as Prisma.InputJsonValue;

export function initialSteps(options: SetupOptions): Steps {
  const steps = Object.fromEntries(SETUP_STEP_KEYS.map((k) => [k, { status: "not_started" }])) as Steps;
  const skip = (k: SetupStepKey) => (steps[k] = { status: "skipped", message: "Not selected" });
  if (!options.database) skip("database");
  if (!options.app) skip("app");
  if (!options.repo) skip("repo");
  if (!options.connect) skip("connect");
  return steps;
}

export async function startSetupRun(opts: {
  projectId: string;
  userId: string;
  options: SetupOptions;
  request?: Request;
}): Promise<string> {
  const project = await prisma.project.findUnique({
    where: { id: opts.projectId },
    select: { id: true, name: true, flyOrgSlug: true },
  });
  if (!project) throw new SetupConflictError("This project doesn't exist.");
  const { app } = opts.options;
  if (app && project.flyOrgSlug && project.flyOrgSlug !== app.orgSlug) {
    throw new SetupConflictError(`${project.name} is already linked to the Fly org ${project.flyOrgSlug}.`);
  }
  if (!opts.options.database && !app && !opts.options.repo) {
    throw new SetupConflictError("Nothing is selected to set up.");
  }
  const open = await prisma.infraSetupRun.findFirst({
    where: { projectId: opts.projectId, status: { in: ["running", "failed", "cancelled"] } },
    select: { id: true, status: true, resources: true },
    orderBy: { createdAt: "desc" },
  });
  if (open && (open.status === "running" || (open.resources as unknown[]).length > 0)) {
    throw new SetupConflictError(
      open.status === "running"
        ? "Setup is already running for this project."
        : "An earlier setup left things behind. It needs to be resumed, or what it created removed, before setup can start again.",
    );
  }
  const run = await prisma.infraSetupRun.create({
    data: {
      projectId: opts.projectId,
      startedById: opts.userId,
      status: "running",
      options: json(opts.options),
      steps: json(initialSteps(opts.options)),
      resources: json([]),
    },
    select: { id: true },
  });
  await logAuditEvent({
    action: "infra.setup.start",
    userId: opts.userId,
    targetId: run.id,
    metadata: {
      projectId: opts.projectId,
      database: opts.options.database ? { orgId: opts.options.database.orgId, name: opts.options.database.name } : null,
      app: app ? { orgSlug: app.orgSlug, name: app.name } : null,
      repo: opts.options.repo ? { template: opts.options.repo.template || null, name: opts.options.repo.name } : null,
    },
    request: opts.request,
  });
  return run.id;
}

async function claimLease(runId: string, now: Date): Promise<boolean> {
  const res = await prisma.infraSetupRun.updateMany({
    where: { id: runId, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    data: { leaseUntil: new Date(now.getTime() + LEASE_MS) },
  });
  return res.count === 1;
}

const failureKeys = (steps: Steps) => SETUP_STEP_KEYS.filter((k) => steps[k].status === "failed");

export function runStatusFor(steps: Steps): SetupRunStatus {
  if (failureKeys(steps).length) return "failed";
  return SETUP_STEP_KEYS.every((k) => steps[k].status === "done" || steps[k].status === "skipped") ? "finished" : "running";
}

async function loadRun(runId: string): Promise<RunRow | null> {
  return prisma.infraSetupRun.findUnique({ where: { id: runId } }) as Promise<RunRow | null>;
}

export async function executeRun(runId: string, opts: { retryKey?: SetupStepKey; now?: () => Date } = {}): Promise<void> {
  const clock = opts.now ?? (() => new Date());
  if (!(await claimLease(runId, clock()))) return;
  try {
    for (;;) {
      const run = await loadRun(runId);
      if (!run || run.status === "cancelled" || run.status === "finished") return;
      const steps = run.steps as Steps;
      const options = run.options as SetupOptions;
      if (run.cancelRequested) {
        await prisma.infraSetupRun.update({ where: { id: runId }, data: { status: "cancelled", cancelRequested: false } });
        return;
      }
      const key = SETUP_STEP_KEYS.find((k) => steps[k].status === "not_started" || steps[k].status === "running");
      if (!key) {
        await finish(runId, steps);
        return;
      }
      const now = clock();
      const resources = [...(run.resources as SetupResource[])];
      const state: SetupStepState = {
        ...steps[key],
        status: "running",
        startedAt: steps[key].startedAt ?? now.toISOString(),
      };
      steps[key] = state;
      await prisma.infraSetupRun.update({
        where: { id: runId },
        data: { status: "running", steps: json(steps), leaseUntil: new Date(now.getTime() + LEASE_MS) },
      });
      const ctx: StepContext = {
        runId,
        projectId: run.projectId,
        userId: run.startedById,
        options,
        resources,
        state,
        now,
        redeploy: opts.retryKey === key,
        addResource: async (r) => {
          resources.push(r);
          await prisma.infraSetupRun.update({ where: { id: runId }, data: { resources: json(resources) } });
        },
      };
      let next: SetupStepState;
      try {
        const result = await STEP_FUNCTIONS[key](ctx);
        next = {
          ...state,
          status: result.status,
          message: result.message,
          link: result.link,
          error: undefined,
          checkedAt: now.toISOString(),
          ...(result.status === "running" ? {} : { finishedAt: clock().toISOString() }),
        };
      } catch (err) {
        logError(`infra.setup.${key}`, err, { runId, projectId: run.projectId });
        next = {
          ...state,
          status: "failed",
          message: err instanceof PartialStepError ? err.done : undefined,
          error: plainSetupError(err, { orgSlug: options.app?.orgSlug, appName: options.app?.name }),
          link: err instanceof SetupStepError ? err.link : undefined,
          finishedAt: clock().toISOString(),
        };
      }
      const fresh = (await loadRun(runId))?.steps as Steps | undefined;
      const merged = { ...(fresh ?? steps), [key]: next } as Steps;
      await prisma.infraSetupRun.update({
        where: { id: runId },
        data: { steps: json(merged), leaseUntil: new Date(clock().getTime() + LEASE_MS) },
      });
      if (next.status === "failed") {
        await prisma.infraSetupRun.update({ where: { id: runId }, data: { status: "failed" } });
        return;
      }
      if (next.status === "running") return;
    }
  } finally {
    await prisma.infraSetupRun.updateMany({ where: { id: runId }, data: { leaseUntil: null } });
    const after = await loadRun(runId);
    if (after && after.status === "running") {
      const steps = after.steps as Steps;
      if (runStatusFor(steps) === "finished") await finish(runId, steps);
    }
  }
}

async function finish(runId: string, steps: Steps) {
  const status = runStatusFor(steps);
  if (status === "running") return;
  await prisma.infraSetupRun.update({
    where: { id: runId },
    data: { status, ...(status === "finished" ? { finishedAt: new Date() } : {}) },
  });
  const run = await loadRun(runId);
  if (status === "finished" && run) await refreshProjectInfra(run.projectId).catch((err) => logError("infra.setup.refresh", err, { runId }));
}

type Actor = { userId: string; request?: Request };

async function audited(action: AuditEvent["action"], runId: string, actor: Actor, metadata: Record<string, unknown> = {}) {
  const run = await loadRun(runId);
  await logAuditEvent({
    action,
    userId: actor.userId,
    targetId: runId,
    metadata: { projectId: run?.projectId ?? null, ...metadata },
    request: actor.request,
  });
}

async function requireRun(runId: string): Promise<RunRow> {
  const run = await loadRun(runId);
  if (!run) throw new SetupConflictError("This setup run no longer exists.");
  return run;
}

const isExecuting = (run: RunRow, now = new Date()) => !!run.leaseUntil && run.leaseUntil > now;

export async function cancelRun(runId: string, actor: Actor): Promise<void> {
  const run = await requireRun(runId);
  if (run.status === "cancelled" || run.status === "finished") throw new SetupConflictError("Setup isn't running.");
  await audited("infra.setup.cancel", runId, actor);
  if (isExecuting(run)) {
    await prisma.infraSetupRun.update({ where: { id: runId }, data: { cancelRequested: true } });
    return;
  }
  await prisma.infraSetupRun.update({ where: { id: runId }, data: { status: "cancelled", cancelRequested: false } });
}

export async function resumeRun(runId: string, actor: Actor): Promise<void> {
  const run = await requireRun(runId);
  if (run.status !== "cancelled" && run.status !== "failed") throw new SetupConflictError("Only a cancelled or failed setup can be resumed.");
  if (isExecuting(run)) throw new SetupConflictError("Setup is still finishing its current step.");
  const steps = run.steps as Steps;
  for (const k of failureKeys(steps)) steps[k] = { status: "not_started" };
  await prisma.infraSetupRun.update({
    where: { id: runId },
    data: { status: "running", cancelRequested: false, steps: json(steps) },
  });
  await audited("infra.setup.resume", runId, actor);
  await executeRun(runId);
}

export async function retryStep(runId: string, key: SetupStepKey, actor: Actor): Promise<void> {
  const run = await requireRun(runId);
  const steps = run.steps as Steps;
  if (run.status === "running" || steps[key].status !== "failed") throw new SetupConflictError("That step hasn't failed.");
  if (isExecuting(run)) throw new SetupConflictError("Setup is still finishing its current step.");
  steps[key] = { status: "not_started" };
  await prisma.infraSetupRun.update({ where: { id: runId }, data: { status: "running", steps: json(steps) } });
  await audited("infra.setup.retry", runId, actor, { step: key });
  await executeRun(runId, { retryKey: key });
}

export async function skipStep(runId: string, key: SetupStepKey, actor: Actor): Promise<void> {
  const run = await requireRun(runId);
  const steps = run.steps as Steps;
  if (run.status === "running" || steps[key].status !== "failed") throw new SetupConflictError("That step hasn't failed.");
  if (isExecuting(run)) throw new SetupConflictError("Setup is still finishing its current step.");
  steps[key] = { status: "skipped", message: "Skipped", finishedAt: new Date().toISOString() };
  await prisma.infraSetupRun.update({ where: { id: runId }, data: { status: "running", steps: json(steps) } });
  await audited("infra.setup.skip", runId, actor, { step: key });
  await executeRun(runId);
}

export type RemoveResult = { name: string; ok: boolean; error?: string };

export async function removeCreated(runId: string, actor: Actor): Promise<RemoveResult[]> {
  const run = await requireRun(runId);
  if (run.status === "running" || isExecuting(run)) throw new SetupConflictError("Setup has to be cancelled before what it created can be removed.");
  const options = run.options as SetupOptions;
  const resources = run.resources as SetupResource[];
  const removedProjects = new Set(resources.filter((r) => r.kind === "neon-project").map((r) => r.id));
  const results: RemoveResult[] = [];
  const remaining: SetupResource[] = [];
  const unlink: Prisma.ProjectUpdateInput = {};
  const project = await prisma.project.findUnique({
    where: { id: run.projectId },
    select: { neonProjectIds: true, flyAppNames: true, repoUrls: true },
  });
  const drop = { neon: new Set<string>(), fly: new Set<string>(), repo: new Set<string>() };

  for (const r of [...resources].reverse()) {
    try {
      if (r.kind === "github-repo") {
        await deleteRepo(r.id);
        drop.repo.add(`https://github.com/${githubOrg()}/${r.id}`);
        await logAuditEvent({ action: "infra.github.repo.destroy", userId: actor.userId, targetId: r.id, metadata: { projectId: run.projectId, runId }, request: actor.request });
      } else if (r.kind === "fly-app") {
        assertFlyAppMutable(r.id);
        const org = options.app?.orgSlug;
        const token = org ? await getFlyWriteTokenForOrg(org) : null;
        if (!token) throw new SetupStepError("DALI OS has no Fly token for this org.");
        await fly.destroyApp(token, r.id);
        drop.fly.add(r.id);
        await logAuditEvent({ action: "infra.fly.destroy", userId: actor.userId, targetId: r.id, metadata: { projectId: run.projectId, runId, app: r.id, target: "app" }, request: actor.request });
      } else if (r.kind === "neon-branch") {
        if (!removedProjects.has(r.projectId ?? "")) {
          assertNeonProjectMutable(r.projectId ?? "");
          await neon.pollOperations(r.projectId!, await neon.deleteBranch(r.projectId!, r.id));
          await logAuditEvent({ action: "infra.neon.destroy", userId: actor.userId, targetId: r.id, metadata: { projectId: run.projectId, runId, kind: "branch", neonProjectId: r.projectId }, request: actor.request });
        }
      } else {
        assertNeonProjectMutable(r.id);
        await neon.deleteProject(r.id);
        drop.neon.add(r.id);
        await logAuditEvent({ action: "infra.neon.destroy", userId: actor.userId, targetId: r.id, metadata: { projectId: run.projectId, runId, kind: "project" }, request: actor.request });
      }
      results.push({ name: r.name, ok: true });
    } catch (err) {
      logError("infra.setup.remove", err, { runId, resource: r.name });
      remaining.push(r);
      results.push({ name: r.name, ok: false, error: plainSetupError(err) });
    }
  }
  remaining.reverse();

  if (project) {
    if (drop.neon.size) unlink.neonProjectIds = { set: project.neonProjectIds.filter((id) => !drop.neon.has(id)) };
    if (drop.fly.size) unlink.flyAppNames = { set: project.flyAppNames.filter((n) => !drop.fly.has(n)) };
    if (drop.repo.size) unlink.repoUrls = { set: project.repoUrls.filter((u) => !drop.repo.has(u)) };
    if (Object.keys(unlink).length) await prisma.project.update({ where: { id: run.projectId }, data: unlink });
  }
  const steps = run.steps as Steps;
  const stepFor: Record<SetupResource["kind"], SetupStepKey> = { "neon-project": "database", "neon-branch": "database", "fly-app": "app", "github-repo": "repo" };
  for (const r of resources) {
    if (!remaining.includes(r)) steps[stepFor[r.kind]] = { status: "not_started" };
  }
  if (!remaining.some((r) => r.step === "database")) steps.connect = steps.connect.status === "skipped" ? steps.connect : { status: "not_started" };
  await prisma.infraSetupRun.update({
    where: { id: runId },
    data: { status: "cancelled", cancelRequested: false, resources: json(remaining), steps: json(steps) },
  });
  await audited("infra.setup.remove", runId, actor, {
    removed: results.filter((r) => r.ok).map((r) => r.name),
    failed: results.filter((r) => !r.ok).map((r) => r.name),
  });
  await refreshProjectInfra(run.projectId).catch((err) => logError("infra.setup.refresh", err, { runId }));
  return results;
}

export type ResumeOutcome = { resumed: number; failures: { runId: string; error: unknown }[] };

export async function resumeStaleRuns(now = new Date()): Promise<ResumeOutcome> {
  const runs = await prisma.infraSetupRun.findMany({
    where: {
      status: "running",
      cancelRequested: false,
      updatedAt: { lt: new Date(now.getTime() - STALE_AFTER_MS) },
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
    },
    select: { id: true },
    orderBy: { updatedAt: "asc" },
    take: MAX_RUNS_PER_TICK,
  });
  const outcome: ResumeOutcome = { resumed: 0, failures: [] };
  for (const r of runs) {
    try {
      await executeRun(r.id);
      outcome.resumed++;
    } catch (err) {
      outcome.failures.push({ runId: r.id, error: err });
    }
  }
  return outcome;
}

export async function refreshRun(runId: string): Promise<void> {
  const run = await loadRun(runId);
  if (!run || run.status !== "running" || isExecuting(run)) return;
  const steps = run.steps as Steps;
  if (steps.firstDeploy.status === "running" && SETUP_STEP_KEYS.every((k) => k === "firstDeploy" || steps[k].status === "done" || steps[k].status === "skipped")) {
    await executeRun(runId);
  }
}

export async function getRunView(opts: { runId?: string; projectId?: string }): Promise<SetupRunView | null> {
  const run = (await prisma.infraSetupRun.findFirst({
    where: opts.runId ? { id: opts.runId } : { projectId: opts.projectId },
    orderBy: { createdAt: "desc" },
  })) as RunRow | null;
  if (!run) return null;
  const starter = run.startedById
    ? await prisma.user.findUnique({ where: { id: run.startedById }, select: { firstName: true, lastName: true } })
    : null;
  const options = run.options as SetupOptions;
  const project = await prisma.project.findUnique({
    where: { id: run.projectId },
    select: { flyOrgSlug: true, flyAppNames: true },
  });
  const appName = options.app?.name ?? project?.flyAppNames[0] ?? null;
  const orgSlug = options.app?.orgSlug ?? project?.flyOrgSlug ?? null;
  let emails: string[] = [];
  if (orgSlug) {
    const term = await currentTerm();
    if (term) {
      const rows = await prisma.projectAssignment.findMany({
        where: { projectId: run.projectId, termId: term.id },
        select: { user: { select: { email: true } } },
      });
      emails = [...new Set(rows.map((r) => r.user.email).filter((e): e is string => !!e))].sort();
    }
  }
  return {
    id: run.id,
    projectId: run.projectId,
    status: run.status as SetupRunStatus,
    cancelRequested: run.cancelRequested,
    startedByName: starter ? `${starter.firstName} ${starter.lastName}`.trim() : null,
    createdAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    steps: run.steps as Steps,
    resources: run.resources as SetupResource[],
    siteUrl: appName ? siteUrl(appName) : null,
    flyInvite: orgSlug && (run.steps as Steps).team.status !== "skipped" ? { orgSlug, membersUrl: flyTeamUrl(orgSlug), emails } : null,
    executing: isExecuting(run),
  };
}
