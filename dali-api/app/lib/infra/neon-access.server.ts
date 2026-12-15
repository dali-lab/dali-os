import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { logError } from "~/lib/log.server";
import { currentTerm } from "~/lib/roles";
import * as neon from "./neon.server";
import { NEON_ACCESS_BATCH, planNeonAccess } from "./neon-access";
import { loadVaultRosters } from "./vault-read.server";
import { assertInfraLinkable } from "./link-guard.server";
import type { NeonAccessPayload } from "./types";

export type NeonAccessResult = { invited: number; granted: number; revoked: number; failed: number; payload: NeonAccessPayload };

type OrgState = { members: neon.NeonOrgMember[]; invited: string[] };

/** Per-org reads shared by every project in one run. */
export type NeonOrgCache = Map<string, Promise<OrgState>>;

function orgState(cache: NeonOrgCache, orgId: string): Promise<OrgState> {
  if (!cache.has(orgId)) {
    cache.set(
      orgId,
      Promise.all([neon.listOrgMembers(orgId), neon.listOrgInvitationEmails(orgId)]).then(([members, invited]) => ({ members, invited })),
    );
  }
  return cache.get(orgId)!;
}

async function formerlyStaffed(projectId: string, termId: string | null): Promise<string[]> {
  const rows = await prisma.projectAssignment.findMany({
    where: { projectId, ...(termId ? { termId: { not: termId } } : {}) },
    select: { user: { select: { daliEmail: true } } },
  });
  return [...new Set(rows.flatMap((r) => (r.user.daliEmail ? [r.user.daliEmail.trim().toLowerCase()] : [])))];
}

export async function syncProjectNeonAccess(
  project: { id: string; neonOrgId: string; neonProjectIds: string[] },
  cache: NeonOrgCache = new Map(),
): Promise<NeonAccessResult> {
  const [rosters, term] = await Promise.all([loadVaultRosters([project.id]), currentTerm()]);
  const staffed = (rosters.get(project.id) ?? []).flatMap((p) => (p.email ? [p.email] : []));
  const former = await formerlyStaffed(project.id, term?.id ?? null);
  const org = await orgState(cache, project.neonOrgId);
  const result: NeonAccessResult = { invited: 0, granted: 0, revoked: 0, failed: 0, payload: { grants: {} } };

  const invited = new Set<string>();
  for (const neonProjectId of project.neonProjectIds) {
    try {
      await assertInfraLinkable(project.id, { neonProjectIds: [neonProjectId] });
    } catch (err) {
      result.failed++;
      logError("infra.neon.access.refused", err, { projectId: project.id, neonProjectId });
      continue;
    }
    const grants = await neon.listProjectGrants(neonProjectId);
    const plan = planNeonAccess({ staffed, formerlyStaffed: former, members: org.members, invited: org.invited, grants });
    const changed = { invited: [] as string[], granted: [] as string[], revoked: [] as string[] };

    const toInvite = plan.invite.filter((e) => !invited.has(e)).slice(0, NEON_ACCESS_BATCH);
    if (toInvite.length > 0) {
      await neon.inviteOrgCollaborators(project.neonOrgId, toInvite).then(
        () => {
          changed.invited.push(...toInvite);
          toInvite.forEach((e) => invited.add(e));
        },
        (err) => {
          result.failed += toInvite.length;
          logError("infra.neon.access.invite", err, { projectId: project.id });
        },
      );
    }
    for (const email of plan.grant.slice(0, NEON_ACCESS_BATCH)) {
      await neon.grantProjectAccess(neonProjectId, email).then(
        () => changed.granted.push(email),
        (err) => {
          result.failed++;
          logError("infra.neon.access.grant", err, { projectId: project.id });
        },
      );
    }
    for (const g of plan.revoke.slice(0, NEON_ACCESS_BATCH)) {
      await neon.revokeProjectAccess(neonProjectId, g.id).then(
        () => changed.revoked.push(g.email),
        (err) => {
          result.failed++;
          logError("infra.neon.access.revoke", err, { projectId: project.id });
        },
      );
    }

    const after = new Set(grants.map((g) => g.email));
    changed.granted.forEach((e) => after.add(e));
    changed.revoked.forEach((e) => after.delete(e));
    result.payload.grants[neonProjectId] = [...after];
    result.invited += changed.invited.length;
    result.granted += changed.granted.length;
    result.revoked += changed.revoked.length;
    if (changed.invited.length + changed.granted.length + changed.revoked.length > 0) {
      await logAuditEvent({
        action: "infra.neon.access",
        userId: null,
        targetId: neonProjectId,
        metadata: { projectId: project.id, ...changed },
      });
    }
  }
  return result;
}
