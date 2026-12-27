import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import type { Prisma } from "~/generated/prisma/client";
import { partnerOrgIdsForUser } from "~/lib/partner-orgs.server";

export { partnerOrgIdsForUser };

// Single source of truth for what an "active" partnership window means:
// startedAt unset-or-past AND endedAt unset-or-future. Archived projects are
// excluded separately (spec: partner access ends on archive) — compose with
// `project: { status: { not: "Archived" } }` where the query starts from
// ProjectPartner.
export function activeProjectPartnerWhere(
  now = new Date(),
): Prisma.ProjectPartnerWhereInput {
  return {
    AND: [
      { OR: [{ startedAt: null }, { startedAt: { lte: now } }] },
      { OR: [{ endedAt: null }, { endedAt: { gt: now } }] },
    ],
  };
}

// Portal visibility: a partnership counts once it has started and keeps read
// access after it ends; archiving the project is what ends access.
export function visibleProjectPartnerWhere(
  now = new Date(),
): Prisma.ProjectPartnerWhereInput {
  return { OR: [{ startedAt: null }, { startedAt: { lte: now } }] };
}

export function partnerProjectsWhere(
  partnerOrgId: string,
  now = new Date(),
): Prisma.ProjectWhereInput {
  return {
    status: { not: "Archived" },
    partners: { some: { partnerOrgId, ...visibleProjectPartnerWhere(now) } },
  };
}

// Applications a partner account may see: its own, those filed under one of its
// orgs, and those from a contact who currently shares one of its orgs.
export function partnerApplicationsWhere(
  contactId: string,
  orgIds: string[],
): Prisma.PartnerApplicationWhereInput {
  const or: Prisma.PartnerApplicationWhereInput[] = [{ applicantContactId: contactId }];
  if (orgIds.length > 0) {
    or.push(
      { partnerOrgId: { in: orgIds } },
      {
        applicantContact: {
          memberships: { some: { orgId: { in: orgIds }, endedAt: null } },
        },
      },
    );
  }
  return { OR: or };
}

// True iff `userSub` is a partner-portal account (has a PartnerContact row).
// Used to mark a partner's collab connection to a shared document read-only —
// they may view and comment, but the body is the team's to edit.
export async function isPartnerUser(userSub: string): Promise<boolean> {
  const row = await prisma.partnerContact.findUnique({
    where: { userId: userSub },
    select: { id: true },
  });
  return row !== null;
}

export function partnerProjectsWhereForOrgs(
  orgIds: string[],
  now = new Date(),
): Prisma.ProjectWhereInput {
  return {
    status: { not: "Archived" },
    partners: {
      some: { partnerOrgId: { in: orgIds }, ...visibleProjectPartnerWhere(now) },
    },
  };
}

// Used by route loaders and authorizeCollabDoc, so this module stays prisma-only.
export async function partnerHasProjectAccess(
  userSub: string,
  projectId: string,
): Promise<boolean> {
  const orgIds = await partnerOrgIdsForUser(userSub);
  if (orgIds.length === 0) return false;
  const link = await prisma.projectPartner.findFirst({
    where: {
      projectId,
      partnerOrgId: { in: orgIds },
      ...visibleProjectPartnerWhere(),
      project: { status: { not: "Archived" } },
    },
    select: { id: true },
  });
  return link !== null;
}

// Link/unlink helpers shared by the internal org page and the project hub so
// validation and audit behavior cannot drift between the two surfaces.

type ActorContext = { actorUserId: string; request?: Request };

export async function linkProjectPartner(
  params: { projectId: string; partnerOrgId: string; startedAt?: Date | null },
  ctx: ActorContext,
  tx?: EventTx,
): Promise<{ id: string } | { error: string }> {
  const project = await prisma.project.findUnique({
    where: { id: params.projectId },
    select: { status: true },
  });
  if (!project) return { error: "Project not found" };
  if (project.status === "Archived") {
    return { error: "Archived projects cannot be linked to a partner" };
  }
  try {
    return await withEventsTx(tx, async (db) => {
      const link = await db.projectPartner.create({
        data: {
          projectId: params.projectId,
          partnerOrgId: params.partnerOrgId,
          startedAt: params.startedAt ?? new Date(),
        },
        select: { id: true },
      });
      await emit(db, {
        type: "partner.project.linked",
        entityId: link.id,
        actor: memberActor(ctx.actorUserId),
        data: { projectId: params.projectId, partnerOrgId: params.partnerOrgId },
        request: ctx.request,
      });
      return link;
    });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") {
      return { error: "This organization is already linked to that project" };
    }
    throw e;
  }
}

export async function updateProjectPartnerDates(
  params: { projectPartnerId: string; startedAt?: Date | null; endedAt?: Date | null },
  ctx: ActorContext,
  tx?: EventTx,
): Promise<{ id: string } | { error: string }> {
  const existing = await prisma.projectPartner.findUnique({
    where: { id: params.projectPartnerId },
    select: { id: true, projectId: true, partnerOrgId: true },
  });
  if (!existing) return { error: "Partnership not found" };
  await withEventsTx(tx, async (db) => {
    await db.projectPartner.update({
      where: { id: params.projectPartnerId },
      data: { startedAt: params.startedAt, endedAt: params.endedAt },
    });
    await emit(db, {
      type: "partner.project.updated",
      entityId: existing.id,
      actor: memberActor(ctx.actorUserId),
      data: {
        projectId: existing.projectId,
        partnerOrgId: existing.partnerOrgId,
        startedAt: params.startedAt?.toISOString() ?? null,
        endedAt: params.endedAt?.toISOString() ?? null,
      },
      request: ctx.request,
    });
  });
  return { id: existing.id };
}

export async function unlinkProjectPartner(
  projectPartnerId: string,
  ctx: ActorContext,
  tx?: EventTx,
): Promise<{ id: string } | { error: string }> {
  const existing = await prisma.projectPartner.findUnique({
    where: { id: projectPartnerId },
    select: { id: true, projectId: true, partnerOrgId: true },
  });
  if (!existing) return { error: "Partnership not found" };
  await withEventsTx(tx, async (db) => {
    await db.projectPartner.delete({ where: { id: projectPartnerId } });
    await emit(db, {
      type: "partner.project.unlinked",
      entityId: existing.id,
      actor: memberActor(ctx.actorUserId),
      data: { projectId: existing.projectId, partnerOrgId: existing.partnerOrgId },
      request: ctx.request,
    });
  });
  return { id: existing.id };
}
