// The console's own writes: bulk cleanup of idle Neon branches and asleep Fly
// apps (Admin), and assigning an unlinked database to a project (Core). Every
// item is re-checked against the cached fleet and the protected-resource guard,
// then removed and audited on its own, so one failure never stops the rest.

import type { Route } from "./+types/api.infra.console";
import { z } from "zod";
import { requireAuth, forbidden } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { parseJson } from "~/lib/validate";
import { logAuditEvent } from "~/lib/audit";
import { prisma } from "~/lib/db.server";
import { logError } from "~/lib/log.server";
import { refreshProjectInfra } from "~/jobs/infra-snapshot.server";
import { getProjectInfraCreds } from "~/lib/infra/project-infra.server";
import { listKnownOrgs, loadProjectInfra } from "~/lib/infra/dashboard.server";
import {
  assertFlyAppMutable,
  assertNeonProjectMutable,
  ProtectedResourceError,
  protectedFlyApps,
  protectedNeonProjectIds,
} from "~/lib/infra/guard.server";
import { appRemovable, idleBranchCandidates, sleepyAppCandidates } from "~/lib/infra/console-model";
import { neonBranchEnv } from "~/lib/infra/infra-view";
import { openPullNumbers } from "~/lib/infra/open-prs.server";
import { plainInfraError } from "~/lib/infra/infra-errors";
import * as fly from "~/lib/infra/fly.server";
import * as neon from "~/lib/infra/neon.server";

const BULK_MAX = 25;

const Body = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("cleanup.branches"),
    projectId: z.string().min(1),
    items: z.array(z.object({ neonProjectId: z.string().min(1), branchId: z.string().min(1) })).min(1).max(BULK_MAX),
  }),
  z.object({
    intent: z.literal("cleanup.apps"),
    items: z.array(z.object({ projectId: z.string().min(1), app: z.string().min(1) })).min(1).max(BULK_MAX),
  }),
  z.object({
    intent: z.literal("neon.assign"),
    projectId: z.string().min(1),
    neonProjectId: z.string().min(1),
  }),
]);

export type BulkResult = {
  ok: true;
  done: number;
  total: number;
  failed: { name: string; reason: string }[];
};

const NOT_CANDIDATE = "It isn't up for cleanup anymore.";
const PROTECTED = "It is a protected platform resource.";

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore) return forbidden(request);
  if (!(await isFeatureEnabled("infra-dashboard", auth.user.sub, roles, request))) return forbidden(request);

  const parsed = await parseJson(request, Body);
  if (parsed instanceof Response) return parsed;
  if (parsed.intent !== "neon.assign" && !roles.isAdmin) return forbidden(request);

  switch (parsed.intent) {
    case "cleanup.branches":
      return cleanBranches(parsed.projectId, parsed.items, auth.user.sub, request);
    case "cleanup.apps":
      return cleanApps(parsed.items, auth.user.sub, request);
    case "neon.assign":
      return assign(parsed.projectId, parsed.neonProjectId, auth.user.sub, request);
  }
}

function knownBranchName(
  fleet: NonNullable<Awaited<ReturnType<typeof loadProjectInfra>>>,
  item: { neonProjectId: string; branchId: string },
): string | undefined {
  return fleet.neon?.projects.find((np) => np.id === item.neonProjectId)?.branches.find((b) => b.id === item.branchId)?.name;
}

function reasonFor(err: unknown): string {
  return err instanceof ProtectedResourceError ? PROTECTED : plainInfraError(err);
}

async function cleanBranches(
  projectId: string,
  items: { neonProjectId: string; branchId: string }[],
  userId: string,
  request: Request,
): Promise<Response> {
  const fleet = await loadProjectInfra(projectId);
  if (!fleet) return Response.json({ error: "Unknown project" }, { status: 404 });
  const candidates = new Map(
    idleBranchCandidates([fleet], protectedNeonProjectIds(), new Date()).map((c) => [`${c.neonProjectId}:${c.branchId}`, c]),
  );
  const live = new Map<string, Map<string, { name: string; default: boolean }> | null>();
  const liveBranches = async (neonProjectId: string) => {
    if (!live.has(neonProjectId)) {
      live.set(
        neonProjectId,
        await neon.listBranches(neonProjectId).then(
          (list) => new Map(list.map((b) => [b.id, { name: b.name, default: b.default }])),
          () => null,
        ),
      );
    }
    return live.get(neonProjectId)!;
  };

  const failed: BulkResult["failed"] = [];
  let done = 0;
  for (const item of items) {
    const candidate = candidates.get(`${item.neonProjectId}:${item.branchId}`);
    const name = candidate?.branchName ?? knownBranchName(fleet, item) ?? item.branchId;
    try {
      assertNeonProjectMutable(item.neonProjectId);
      if (!candidate) {
        failed.push({ name, reason: NOT_CANDIDATE });
        continue;
      }
      const branches = await liveBranches(item.neonProjectId);
      const current = branches?.get(item.branchId);
      if (!branches) {
        failed.push({ name, reason: plainInfraError(null) });
        continue;
      }
      if (!current) {
        failed.push({ name, reason: "It no longer exists." });
        continue;
      }
      const env = neonBranchEnv(current);
      if (current.default || env === "production" || env === "staging") {
        failed.push({ name, reason: NOT_CANDIDATE });
        continue;
      }
      const ops = await neon.deleteBranch(item.neonProjectId, item.branchId);
      await neon.pollOperations(item.neonProjectId, ops);
      await logAuditEvent({
        action: "infra.neon.destroy",
        userId,
        targetId: item.branchId,
        metadata: { projectId, kind: "branch", neonProjectId: item.neonProjectId, name, bulk: true },
        request,
      });
      done++;
    } catch (err) {
      logError("infra.cleanup.branch", err, { projectId, neonProjectId: item.neonProjectId, branchId: item.branchId });
      failed.push({ name, reason: reasonFor(err) });
    }
  }
  return Response.json({ ok: true, done, total: items.length, failed } satisfies BulkResult);
}

async function cleanApps(items: { projectId: string; app: string }[], userId: string, request: Request): Promise<Response> {
  const openPrs = await openPullNumbers();
  const open = openPrs ? new Set(openPrs) : null;
  const fleets = new Map<string, Awaited<ReturnType<typeof loadProjectInfra>>>();
  const tokens = new Map<string, string | null>();
  const failed: BulkResult["failed"] = [];
  let done = 0;

  for (const item of items) {
    try {
      assertFlyAppMutable(item.app);
      if (!fleets.has(item.projectId)) fleets.set(item.projectId, await loadProjectInfra(item.projectId));
      const fleet = fleets.get(item.projectId);
      const candidate = fleet
        ? sleepyAppCandidates([fleet], protectedFlyApps(), new Date(), open).find((c) => c.app === item.app)
        : undefined;
      if (!candidate || !appRemovable(candidate)) {
        failed.push({ name: item.app, reason: candidate?.preview ? "Its pull request is still open." : NOT_CANDIDATE });
        continue;
      }
      if (!tokens.has(item.projectId)) {
        tokens.set(item.projectId, (await getProjectInfraCreds(item.projectId))?.flyWriteToken ?? null);
      }
      const token = tokens.get(item.projectId);
      if (!token) {
        failed.push({ name: item.app, reason: "DALI OS has no Fly token for this project's org." });
        continue;
      }
      await fly.destroyApp(token, item.app);
      await logAuditEvent({
        action: "infra.fly.destroy",
        userId,
        targetId: item.app,
        metadata: { projectId: item.projectId, app: item.app, target: "app", bulk: true },
        request,
      });
      done++;
    } catch (err) {
      logError("infra.cleanup.app", err, { projectId: item.projectId, app: item.app });
      failed.push({ name: item.app, reason: reasonFor(err) });
    }
  }
  return Response.json({ ok: true, done, total: items.length, failed } satisfies BulkResult);
}

async function assign(projectId: string, neonProjectId: string, userId: string, request: Request): Promise<Response> {
  const [project, orgs, owner] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, kind: true, neonOrgId: true } }),
    listKnownOrgs(),
    prisma.project.findFirst({ where: { neonProjectIds: { has: neonProjectId } }, select: { name: true } }),
  ]);
  if (!project || project.kind !== "Standard") return Response.json({ error: "Unknown project" }, { status: 404 });
  const org = orgs.neon.find((o) => o.resources.some((r) => r.id === neonProjectId));
  if (!org) return Response.json({ error: "That database isn't in the shared Neon org." }, { status: 404 });
  if (owner) return Response.json({ error: `${owner.name} already has that database.` }, { status: 409 });
  if (project.neonOrgId && project.neonOrgId !== org.orgId) {
    return Response.json({ error: `${project.name} uses a different Neon org.` }, { status: 409 });
  }
  const databaseName = org.resources.find((r) => r.id === neonProjectId)!.name;
  await prisma.project.update({
    where: { id: projectId },
    data: { neonProjectIds: { push: neonProjectId }, ...(project.neonOrgId ? {} : { neonOrgId: org.orgId }) },
  });
  await logAuditEvent({
    action: "infra.neon.assign",
    userId,
    targetId: neonProjectId,
    metadata: { projectId, databaseName, neonOrgId: org.orgId },
    request,
  });
  await refreshProjectInfra(projectId);
  return Response.json({ ok: true, projectName: project.name, databaseName });
}
