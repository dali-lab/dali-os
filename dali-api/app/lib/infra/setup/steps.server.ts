import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { logError } from "~/lib/log.server";
import { currentTerm } from "~/lib/roles";
import { syncProjectTeam } from "~/projects/lib/github-team-sync";
import { normalizeRepo } from "~/projects/lib/github-task-sync";
import * as fly from "~/lib/infra/fly.server";
import * as neon from "~/lib/infra/neon.server";
import { assertFlyAppMutable, assertNeonProjectMutable } from "~/lib/infra/guard.server";
import { assertInfraLinkable } from "~/lib/infra/link-guard.server";
import { isAllowedRepo } from "~/lib/github-repo-policy.server";
import { getFlyWriteTokenForOrg } from "~/lib/infra/project-infra.server";
import { createProjectVaultGroup } from "~/lib/infra/vault-sync.server";
import { vaultwardenConfigured } from "~/lib/infra/vaultwarden.server";
import { DEPLOY_WORKFLOW_PATH, FLY_TOML_PATH, deployWorkflow, flyToml } from "./deploy-files";
import { SetupStepError } from "./errors.server";
import * as gh from "./github.server";
import {
  FLY_REGION,
  SIZE_PRESETS,
  type SetupOptions,
  type SetupResource,
  type SetupStepKey,
  type SetupStepState,
} from "./types";

export const NEON_DEFAULT_QUOTA = {
  active_time_seconds: 0,
  compute_time_seconds: 1000 * 3600,
  written_data_bytes: 0,
  data_transfer_bytes: 100 * 1024 ** 3,
  logical_size_bytes: 10 * 1024 ** 3,
} as const;

export const FIRST_DEPLOY_WAIT_MS = 10 * 60 * 1000;
export const FIRST_DEPLOY_GIVE_UP_MS = 6 * 60 * 60 * 1000;
export const DEPLOY_CHECK_INTERVAL_MS = 10 * 1000;

export type StepResult = Pick<SetupStepState, "status" | "message" | "link">;

export class PartialStepError extends SetupStepError {
  done: string;
  constructor(done: string, message: string) {
    super(message);
    this.done = done;
  }
}

export type StepContext = {
  runId: string;
  projectId: string;
  userId: string | null;
  options: SetupOptions;
  resources: SetupResource[];
  state: SetupStepState;
  now: Date;
  redeploy: boolean;
  addResource: (r: SetupResource) => Promise<void>;
};

type ProjectRow = {
  name: string;
  flyOrgSlug: string | null;
  flyAppNames: string[];
  neonProjectIds: string[];
  githubTeamSlug: string | null;
  repoUrls: string[];
  vaultwardenGroupId: string | null;
};

async function loadProject(projectId: string): Promise<ProjectRow> {
  const p = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      name: true,
      flyOrgSlug: true,
      flyAppNames: true,
      neonProjectIds: true,
      githubTeamSlug: true,
      repoUrls: true,
      vaultwardenGroupId: true,
    },
  });
  if (!p) throw new SetupStepError("This project no longer exists.");
  return p;
}

const audit = (ctx: StepContext, action: Parameters<typeof logAuditEvent>[0]["action"], targetId: string, metadata: Record<string, unknown>) =>
  logAuditEvent({ action, userId: ctx.userId, targetId, metadata: { projectId: ctx.projectId, runId: ctx.runId, ...metadata } });

export const siteUrl = (appName: string) => `https://${appName}.fly.dev`;

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

async function flyToken(orgSlug: string): Promise<string> {
  const token = await getFlyWriteTokenForOrg(orgSlug);
  if (!token) {
    throw new SetupStepError(`DALI OS has no Fly token for ${orgSlug}. An org token can be pasted on the infrastructure page.`);
  }
  return token;
}

function recorded(ctx: StepContext, kind: SetupResource["kind"]) {
  return ctx.resources.find((r) => r.kind === kind);
}

async function ensureMachine(ctx: StepContext, token: string, appName: string, minSecretsVersion: number | null) {
  const size = SIZE_PRESETS.find((p) => p.key === ctx.options.app?.size) ?? SIZE_PRESETS[1];
  const machines = await fly.listMachines(token, appName);
  if (machines.length > 0) return;
  await fly.createPlaceholderMachine(token, appName, {
    region: FLY_REGION,
    cpus: size.cpus,
    memoryMb: size.memoryMb,
    minSecretsVersion,
  });
}

function existingRepoName(project: ProjectRow): string | null {
  const org = process.env.GITHUB_ORG;
  for (const url of project.repoUrls) {
    const norm = normalizeRepo(url);
    if (norm && norm.split("/")[0] === org && isAllowedRepo(norm)) return norm.split("/")[1];
  }
  return null;
}

async function database(ctx: StepContext): Promise<StepResult> {
  const o = ctx.options.database;
  if (!o) return { status: "skipped", message: "Not selected" };
  let neonId = recorded(ctx, "neon-project")?.id ?? null;
  if (!neonId) {
    const created = await neon.createProject(o.orgId, o.name);
    if (!created.projectId) throw new SetupStepError("Neon didn't return the new database.");
    neonId = created.projectId;
    await ctx.addResource({ kind: "neon-project", id: neonId, name: o.name, step: "database" });
    await prisma.project.update({
      where: { id: ctx.projectId },
      data: { neonOrgId: o.orgId, neonProjectIds: { push: neonId } },
    });
    await audit(ctx, "infra.neon.project.create", neonId, { name: o.name, orgId: o.orgId });
    await neon.pollOperations(neonId, created.operations);
  }
  assertNeonProjectMutable(neonId);
  await neon.setProjectQuota(neonId, { ...NEON_DEFAULT_QUOTA });
  await audit(ctx, "infra.neon.quota", neonId, { ...NEON_DEFAULT_QUOTA });
  if (o.stagingBranch) {
    const branches = await neon.listBranches(neonId);
    if (!branches.some((b) => b.name === "staging")) {
      const made = await neon.createBranch(neonId, "staging");
      if (made.branchId) await ctx.addResource({ kind: "neon-branch", id: made.branchId, name: "staging", step: "database", projectId: neonId });
      await neon.pollOperations(neonId, made.operations);
    }
  }
  return {
    status: "done",
    message: `${o.stagingBranch ? "Production and staging branches" : "Production branch"}, 1,000 CU-hour limit`,
  };
}

async function app(ctx: StepContext): Promise<StepResult> {
  const o = ctx.options.app;
  if (!o) return { status: "skipped", message: "Not selected" };
  const project = await loadProject(ctx.projectId);
  if (project.flyOrgSlug && project.flyOrgSlug !== o.orgSlug) {
    throw new SetupStepError(`${project.name} is already linked to the Fly org ${project.flyOrgSlug}.`);
  }
  assertFlyAppMutable(o.name);
  const token = await flyToken(o.orgSlug);
  if (!recorded(ctx, "fly-app")) {
    const found = await fly.lookupApp(token, o.name);
    if (found.exists) {
      throw new SetupStepError(`Another Fly app already uses the name ${o.name}, so setup needs a different name.`);
    }
    await fly.createApp(token, o.orgSlug, o.name, `dali-os-setup-${ctx.runId}-${o.name}`);
    await ctx.addResource({ kind: "fly-app", id: o.name, name: o.name, step: "app" });
    await audit(ctx, "infra.fly.app.create", o.name, { orgSlug: o.orgSlug });
  }
  for (const type of ["shared_v4", "v6"] as const) {
    try {
      await fly.allocateIp(token, o.name, type);
    } catch (err) {
      if (!(err instanceof fly.FlyApiError && err.status === 422 && /already/i.test(err.message))) throw err;
    }
  }
  const shared = await prisma.project.count({ where: { flyOrgSlug: o.orgSlug, id: { not: ctx.projectId } } });
  await prisma.project.update({
    where: { id: ctx.projectId },
    data: {
      flyOrgSlug: o.orgSlug,
      flyWholeOrg: project.flyOrgSlug === o.orgSlug ? undefined : shared === 0,
      ...(project.flyAppNames.includes(o.name) ? {} : { flyAppNames: { push: o.name } }),
    },
  });
  if (!ctx.options.connect) await ensureMachine(ctx, token, o.name, null);
  return { status: "done", message: `${o.name}.fly.dev` };
}

async function repo(ctx: StepContext): Promise<StepResult> {
  const o = ctx.options.repo;
  if (!o) return { status: "skipped", message: "Not selected" };
  const org = gh.githubOrg();
  if (!recorded(ctx, "github-repo")) {
    if (await gh.repoExists(o.name)) {
      throw new SetupStepError(`A GitHub repository named ${o.name} already exists, so setup needs a different name.`);
    }
    await gh.createRepo(o.name, o.template || null);
    await ctx.addResource({ kind: "github-repo", id: o.name, name: `${org}/${o.name}`, step: "repo" });
    await audit(ctx, "infra.github.repo.create", o.name, { template: o.template || null });
  }
  if (!(await gh.waitForRepoContent(o.name))) {
    throw new SetupStepError("GitHub is still copying the template. The step can be retried in a minute.");
  }
  const url = `https://github.com/${org}/${o.name}`;
  const project = await loadProject(ctx.projectId);
  if (!project.repoUrls.includes(url)) {
    await prisma.project.update({ where: { id: ctx.projectId }, data: { repoUrls: { push: url } } });
  }
  return {
    status: "done",
    message: `${org}/${o.name}${o.template ? ` from ${o.template}` : ", empty"}`,
    link: { label: "Open in GitHub ↗", href: url },
  };
}

async function connect(ctx: StepContext): Promise<StepResult> {
  if (!ctx.options.connect) return { status: "skipped", message: "Not selected" };
  const project = await loadProject(ctx.projectId);
  const appName = ctx.options.app?.name ?? project.flyAppNames[0] ?? null;
  const orgSlug = ctx.options.app?.orgSlug ?? project.flyOrgSlug;
  const repoName = ctx.options.repo?.name ?? existingRepoName(project);
  const neonId = recorded(ctx, "neon-project")?.id ?? project.neonProjectIds[0] ?? null;
  if (!appName || !orgSlug || (!neonId && !repoName && !ctx.options.app)) {
    return { status: "skipped", message: "Nothing to connect" };
  }
  await assertInfraLinkable(ctx.projectId, { flyAppNames: [appName], neonProjectIds: neonId ? [neonId] : [] });
  const token = await flyToken(orgSlug);
  const parts: string[] = [];
  let secretsVersion: number | null = null;
  await audit(ctx, "infra.setup.connect", appName, { orgSlug, neonProjectId: neonId, repo: repoName });
  if (neonId) {
    secretsVersion = await fly.setSecret(token, appName, "DATABASE_URL", await neon.getConnectionUri(neonId));
    parts.push("DATABASE_URL on the app");
  }
  if (ctx.options.app) await ensureMachine(ctx, token, appName, secretsVersion);
  if (repoName) {
    await gh.setActionsSecret(repoName, "FLY_API_TOKEN", await fly.mintDeployToken(token, appName));
    parts.push("deploy token on the repo");
  }
  if (parts.length === 0) return { status: "done", message: "Placeholder machine started" };
  return { status: "done", message: parts.join(", ") };
}

async function deployFiles(ctx: StepContext): Promise<StepResult> {
  const project = await loadProject(ctx.projectId);
  const repoName = ctx.options.repo?.name;
  const appName = ctx.options.app?.name ?? project.flyAppNames[0];
  if (!repoName || !appName) return { status: "skipped", message: "Nothing to add" };
  const added: string[] = [];
  if (!(await gh.fileExists(repoName, FLY_TOML_PATH))) {
    await gh.putFile(repoName, FLY_TOML_PATH, flyToml(appName, ctx.options.app?.size ?? "shared-1x-1gb"), "Add Fly config");
    added.push("fly.toml");
  }
  if (!(await gh.fileExists(repoName, DEPLOY_WORKFLOW_PATH))) {
    await gh.putFile(repoName, DEPLOY_WORKFLOW_PATH, deployWorkflow(), "Add Fly deploy workflow");
    added.push("the deploy workflow");
  }
  return {
    status: "done",
    message: added.length ? `${added.join(" and ")} added` : "The template already has them",
  };
}

async function rosterCount(projectId: string): Promise<number> {
  const term = await currentTerm();
  if (!term) return 0;
  const rows = await prisma.projectAssignment.findMany({
    where: { projectId, termId: term.id },
    select: { userId: true },
  });
  return new Set(rows.map((r) => r.userId)).size;
}
export { rosterCount };

async function team(ctx: StepContext): Promise<StepResult> {
  const project = await loadProject(ctx.projectId);
  const done: string[] = [];
  const problems: string[] = [];
  const repoOpt = ctx.options.repo;
  if (repoOpt?.teamAccess) {
    try {
      const slug = project.githubTeamSlug?.trim() || slugify(repoOpt.name);
      if (!project.githubTeamSlug?.trim()) {
        await prisma.project.update({ where: { id: ctx.projectId }, data: { githubTeamSlug: slug } });
      }
      const report = await gh.withPermission("Members (write)", () => syncProjectTeam(ctx.projectId));
      if (report.status === "error") {
        logError("infra.setup.team-sync", new Error(report.message), { projectId: ctx.projectId });
        if (!report.teamCreated && report.membersEnsured === 0 && report.memberErrors.length === 0 && report.repos.length === 0) {
          problems.push("The GitHub team couldn't be made.");
        } else {
          if (report.memberErrors.length) {
            problems.push(`${report.memberErrors.length} ${report.memberErrors.length === 1 ? "person" : "people"} couldn't be added to the GitHub team.`);
          }
          if (report.repos.some((r) => r.status === "error")) problems.push("The team couldn't be given write access to the repo.");
        }
      } else {
        done.push(`GitHub team ${report.slug}`);
      }
    } catch (err) {
      if (err instanceof SetupStepError) problems.push(err.message);
      else {
        logError("infra.setup.team", err, { projectId: ctx.projectId });
        problems.push("The GitHub team couldn't be made.");
      }
    }
  }
  if (vaultwardenConfigured() && !project.vaultwardenGroupId) {
    try {
      await createProjectVaultGroup(ctx.projectId);
      done.push("Vaultwarden group made");
    } catch (err) {
      logError("infra.setup.vault-group", err, { projectId: ctx.projectId });
      problems.push("The Vaultwarden group couldn't be made.");
    }
  } else if (project.vaultwardenGroupId) {
    done.push("Vaultwarden group already linked");
  }
  if (ctx.options.app || project.flyAppNames.length) done.push("Fly invites on the infra page");
  if (problems.length) throw new PartialStepError(done.join(" · "), problems.join(" "));
  if (done.length === 0) return { status: "skipped", message: "Nothing to set up" };
  return { status: "done", message: done.join(" · ") };
}

async function firstDeploy(ctx: StepContext): Promise<StepResult> {
  const project = await loadProject(ctx.projectId);
  const repoName = ctx.options.repo?.name ?? existingRepoName(project);
  const appName = ctx.options.app?.name ?? project.flyAppNames[0];
  if (!repoName || !appName) return { status: "skipped", message: "No repo and app to deploy" };
  const startedAt = ctx.state.startedAt ? new Date(ctx.state.startedAt) : ctx.now;
  const waited = ctx.now.getTime() - startedAt.getTime();
  const redeploy = ctx.redeploy;
  if (ctx.state.checkedAt && ctx.now.getTime() - new Date(ctx.state.checkedAt).getTime() < DEPLOY_CHECK_INTERVAL_MS && ctx.state.status === "running") {
    return { status: "running", message: ctx.state.message, link: ctx.state.link };
  }
  if (redeploy) await gh.dispatchDeploy(repoName);
  const run = await gh.latestDeployRun(repoName);
  const fresh = run && (!redeploy || new Date(run.createdAt) >= startedAt) ? run : null;
  if (!fresh) {
    if (waited > FIRST_DEPLOY_GIVE_UP_MS || (!redeploy && waited > FIRST_DEPLOY_WAIT_MS)) {
      return { status: "skipped", message: "No deploy has started yet. A push to main starts one." };
    }
    if (waited > 60_000 && !ctx.state.link) await gh.dispatchDeploy(repoName);
    return { status: "running", message: "Waiting for GitHub Actions" };
  }
  const link = { label: "View run ↗", href: fresh.htmlUrl };
  if (fresh.status !== "completed") {
    if (waited > FIRST_DEPLOY_GIVE_UP_MS) return { status: "skipped", message: "The deploy status isn't available here. The run in GitHub has it.", link };
    return { status: "running", message: "Running in GitHub Actions", link };
  }
  if (fresh.conclusion === "success") {
    return { status: "done", message: `${appName}.fly.dev is live`, link: { label: "Open site ↗", href: siteUrl(appName) } };
  }
  const failure = new SetupStepError("The first deploy didn't succeed. The run in GitHub shows why.");
  failure.link = link;
  throw failure;
}

export const STEP_FUNCTIONS: Record<SetupStepKey, (ctx: StepContext) => Promise<StepResult>> = {
  database,
  app,
  repo,
  connect,
  deployFiles,
  team,
  firstDeploy,
};
