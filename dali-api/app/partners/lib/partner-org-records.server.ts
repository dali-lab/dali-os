import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { logPartnerActivity } from "./partner-activity.server";
import { upsertPartnerContactByEmail } from "./partner-contact-records.server";
import { planOrgMerge } from "./partner-org";

export type OrgCtx = { actorUserId: string; request?: Request };

type NewOrgContact = { email: string; name: string } | { contactId: string };

export async function createPartnerOrg(
  input: { name: string; website?: string | null; isIndividual: boolean; contact?: NewOrgContact; via?: string },
  ctx: OrgCtx,
  tx?: EventTx,
): Promise<{ id: string; name: string }> {
  return withEventsTx(tx, async (db) => {
    const org = await db.partnerOrg.create({
      data: { name: input.name, website: input.website ?? null, isIndividual: input.isIndividual },
      select: { id: true, name: true },
    });
    await emit(db, {
      type: "partner.org.created",
      entityId: org.id,
      actor: memberActor(ctx.actorUserId),
      data: { isIndividual: input.isIndividual },
      request: ctx.request,
      auditMetadata: input.via ? { via: input.via } : undefined,
    });
    if (input.contact) {
      const contactId =
        "contactId" in input.contact
          ? input.contact.contactId
          : (
              await upsertPartnerContactByEmail(
                { email: input.contact.email, create: { name: input.contact.name }, update: { name: input.contact.name } },
                ctx,
                db,
              )
            ).id;
      const membership = await addMembership(db, org.id, contactId, ctx, "create");
      await db.partnerOrg.update({ where: { id: org.id }, data: { primaryContactId: membership.id } });
    }
    return org;
  });
}

export async function updatePartnerOrg(
  orgId: string,
  data: Prisma.PartnerOrgUncheckedUpdateManyInput,
  ctx: OrgCtx & { via?: string },
  tx?: EventTx,
): Promise<boolean> {
  const fields = Object.keys(data).sort();
  return withEventsTx(tx, async (db) => {
    const { count } = await db.partnerOrg.updateMany({ where: { id: orgId }, data });
    if (count === 0) return false;
    await emit(db, {
      type: "partner.org.updated",
      entityId: orgId,
      actor: memberActor(ctx.actorUserId),
      data: { fields },
      request: ctx.request,
      auditMetadata: ctx.via ? { via: ctx.via } : undefined,
    });
    return true;
  });
}

export type MergeOrgResult =
  | { ok: true; survivorOrgId: string }
  | { error: "not-found"; missingOrgId: string }
  | { error: "same-org" };

export async function mergePartnerOrgs(
  input: { orgId: string; survivorOrgId: string },
  ctx: OrgCtx,
  tx?: EventTx,
): Promise<MergeOrgResult> {
  const { orgId, survivorOrgId } = input;
  if (orgId === survivorOrgId) return { error: "same-org" };
  const [org, survivor] = await Promise.all([
    prisma.partnerOrg.findUnique({ where: { id: orgId }, select: { id: true, name: true } }),
    prisma.partnerOrg.findUnique({ where: { id: survivorOrgId }, select: { id: true } }),
  ]);
  if (!org) return { error: "not-found", missingOrgId: orgId };
  if (!survivor) return { error: "not-found", missingOrgId: survivorOrgId };

  const [sourceMemberships, survivorMemberships, sourceProjectLinks, survivorProjectLinks] = await Promise.all([
    prisma.partnerMembership.findMany({ where: { orgId, endedAt: null }, select: { id: true, contactId: true } }),
    prisma.partnerMembership.findMany({ where: { orgId: survivorOrgId, endedAt: null }, select: { contactId: true } }),
    prisma.projectPartner.findMany({ where: { partnerOrgId: orgId }, select: { id: true, projectId: true } }),
    prisma.projectPartner.findMany({ where: { partnerOrgId: survivorOrgId }, select: { projectId: true } }),
  ]);
  const plan = planOrgMerge({
    sourceMemberships,
    survivorContactIds: survivorMemberships.map((m) => m.contactId),
    sourceProjectLinks,
    survivorProjectIds: survivorProjectLinks.map((p) => p.projectId),
  });

  await withEventsTx(tx, async (db) => {
    if (plan.membershipIdsToRepoint.length > 0) {
      await db.partnerMembership.updateMany({
        where: { id: { in: plan.membershipIdsToRepoint } },
        data: { orgId: survivorOrgId },
      });
    }
    if (plan.projectLinkIdsToRepoint.length > 0) {
      await db.projectPartner.updateMany({
        where: { id: { in: plan.projectLinkIdsToRepoint } },
        data: { partnerOrgId: survivorOrgId },
      });
    }
    if (plan.projectLinkIdsToRemove.length > 0) {
      await db.projectPartner.deleteMany({ where: { id: { in: plan.projectLinkIdsToRemove } } });
    }
    await db.partnerApplication.updateMany({ where: { partnerOrgId: orgId }, data: { partnerOrgId: survivorOrgId } });
    await db.partnerActivity.updateMany({ where: { orgId }, data: { orgId: survivorOrgId } });
    await db.partnerInvite.updateMany({ where: { partnerOrgId: orgId }, data: { partnerOrgId: survivorOrgId } });
    await db.partnerInvoice.updateMany({ where: { orgId }, data: { orgId: survivorOrgId } });
    await db.partnerOrg.delete({ where: { id: orgId } });
    await logPartnerActivity(db, {
      orgId: survivorOrgId,
      actorUserId: ctx.actorUserId,
      type: "OrgUpdated",
      metadata: { mergedFromOrgId: orgId, mergedFromName: org.name },
    });
    await emit(db, {
      type: "partner.org.merged",
      entityId: survivorOrgId,
      actor: memberActor(ctx.actorUserId),
      data: {
        mergedOrgId: orgId,
        membershipIdsMoved: plan.membershipIdsToRepoint,
        projectLinkIdsMoved: plan.projectLinkIdsToRepoint,
        projectLinkIdsRemoved: plan.projectLinkIdsToRemove,
      },
      request: ctx.request,
    });
  });
  return { ok: true, survivorOrgId };
}

export type DeleteOrgResult = { ok: true } | { error: "not-found" | "not-empty" };

export async function deletePartnerOrg(orgId: string, ctx: OrgCtx, tx?: EventTx): Promise<DeleteOrgResult> {
  const org = await prisma.partnerOrg.findUnique({
    where: { id: orgId },
    select: { id: true, name: true, isIndividual: true },
  });
  if (!org) return { error: "not-found" };
  const [memberCount, projectCount, applicationCount, pendingInviteCount] = await Promise.all([
    prisma.partnerMembership.count({ where: { orgId, endedAt: null } }),
    prisma.projectPartner.count({ where: { partnerOrgId: orgId } }),
    prisma.partnerApplication.count({ where: { partnerOrgId: orgId } }),
    prisma.partnerInvite.count({
      where: { partnerOrgId: orgId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    }),
  ]);
  if ((!org.isIndividual && memberCount) || projectCount || applicationCount || pendingInviteCount) {
    return { error: "not-empty" };
  }
  const cascaded = await prisma.partnerMembership.findMany({ where: { orgId, endedAt: null }, select: { id: true } });
  await withEventsTx(tx, async (db) => {
    await db.partnerInvite.deleteMany({ where: { partnerOrgId: orgId } });
    await db.partnerOrg.delete({ where: { id: orgId } });
    for (const membership of cascaded) {
      await emit(db, {
        type: "partner.member.removed",
        entityId: membership.id,
        actor: memberActor(ctx.actorUserId),
        data: { orgId },
        request: ctx.request,
        auditMetadata: { cascadedFromOrgDelete: true },
      });
    }
    await emit(db, {
      type: "partner.org.deleted",
      entityId: orgId,
      actor: memberActor(ctx.actorUserId),
      data: {},
      request: ctx.request,
      auditMetadata: { name: org.name },
    });
  });
  return { ok: true };
}

export async function insertPartnerMembership(
  db: EventTx,
  orgId: string,
  contactId: string,
  ctx: OrgCtx,
  role?: string | null,
) {
  return addMembership(db, orgId, contactId, ctx, "create", role);
}

async function addMembership(
  db: EventTx,
  orgId: string,
  contactId: string,
  ctx: OrgCtx,
  mode: "create" | "upsert",
  role?: string | null,
): Promise<{ id: string }> {
  const membership =
    mode === "create"
      ? await db.partnerMembership.create({ data: { contactId, orgId, ...(role ? { role } : {}) }, select: { id: true } })
      : await db.partnerMembership.upsert({
          where: { contactId_orgId: { contactId, orgId } },
          create: { contactId, orgId },
          update: { endedAt: null },
          select: { id: true },
        });
  await emit(db, {
    type: "partner.member.added",
    entityId: membership.id,
    actor: memberActor(ctx.actorUserId),
    data: { orgId, contactId },
    request: ctx.request,
  });
  return membership;
}

export async function addPartnerMember(orgId: string, contactId: string, ctx: OrgCtx, tx?: EventTx) {
  return withEventsTx(tx, async (db) => {
    const membership = await addMembership(db, orgId, contactId, ctx, "upsert");
    await logPartnerActivity(db, {
      orgId,
      actorUserId: ctx.actorUserId,
      type: "MemberAdded",
      metadata: { contactId },
    });
    return membership;
  });
}

export async function setPartnerMemberRole(
  input: { orgId: string; membershipId: string; role: string | null },
  ctx: OrgCtx,
  tx?: EventTx,
): Promise<boolean> {
  return withEventsTx(tx, async (db) => {
    const { count } = await db.partnerMembership.updateMany({
      where: { id: input.membershipId, orgId: input.orgId, endedAt: null },
      data: { role: input.role },
    });
    if (count !== 1) return false;
    await emit(db, {
      type: "partner.member.updated",
      entityId: input.membershipId,
      actor: memberActor(ctx.actorUserId),
      data: { orgId: input.orgId, fields: ["role"] },
      request: ctx.request,
    });
    return true;
  });
}

export async function removePartnerMember(
  input: { orgId: string; membershipId: string },
  ctx: OrgCtx,
  tx?: EventTx,
): Promise<boolean> {
  const member = await prisma.partnerMembership.findFirst({
    where: { id: input.membershipId, orgId: input.orgId, endedAt: null },
    select: { id: true },
  });
  if (!member) return false;
  await withEventsTx(tx, async (db) => {
    await db.partnerOrg.updateMany({
      where: { id: input.orgId, primaryContactId: input.membershipId },
      data: { primaryContactId: null },
    });
    await db.partnerMembership.update({ where: { id: input.membershipId }, data: { endedAt: new Date() } });
    await logPartnerActivity(db, {
      orgId: input.orgId,
      actorUserId: ctx.actorUserId,
      type: "MemberRemoved",
      metadata: { membershipId: input.membershipId },
    });
    await emit(db, {
      type: "partner.member.removed",
      entityId: input.membershipId,
      actor: memberActor(ctx.actorUserId),
      data: { orgId: input.orgId },
      request: ctx.request,
    });
  });
  return true;
}

export type MoveMemberResult = { ok: true } | { error: "member-not-found" | "target-not-found" | "same-org" };

export async function movePartnerMember(
  input: { orgId: string; membershipId: string; targetOrgId: string },
  ctx: OrgCtx,
  tx?: EventTx,
): Promise<MoveMemberResult> {
  if (input.targetOrgId === input.orgId) return { error: "same-org" };
  const [member, target] = await Promise.all([
    prisma.partnerMembership.findFirst({
      where: { id: input.membershipId, orgId: input.orgId, endedAt: null },
      select: { id: true, contactId: true },
    }),
    prisma.partnerOrg.findUnique({ where: { id: input.targetOrgId }, select: { id: true } }),
  ]);
  if (!member) return { error: "member-not-found" };
  if (!target) return { error: "target-not-found" };
  await withEventsTx(tx, async (db) => {
    await db.partnerOrg.updateMany({
      where: { id: input.orgId, primaryContactId: input.membershipId },
      data: { primaryContactId: null },
    });
    await db.partnerMembership.update({ where: { id: input.membershipId }, data: { endedAt: new Date() } });
    await db.partnerMembership.create({ data: { contactId: member.contactId, orgId: input.targetOrgId } });
    await emit(db, {
      type: "partner.member.moved",
      entityId: input.membershipId,
      actor: memberActor(ctx.actorUserId),
      data: { fromOrgId: input.orgId, toOrgId: input.targetOrgId },
      request: ctx.request,
    });
  });
  return { ok: true };
}
