import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type By = { actorId: string; request?: Request };

export async function addApplicationDomain(
  args: { applicationId: string; domainId: string; expectedMembers?: number } & By,
  tx?: EventTx,
): Promise<{ id: string }> {
  return withEventsTx(tx, async (db) => {
    const row = await db.partnerApplicationDomain.create({
      data: {
        applicationId: args.applicationId,
        domainId: args.domainId,
        ...(args.expectedMembers !== undefined ? { expectedMembers: args.expectedMembers } : {}),
      },
      select: { id: true },
    });
    await emit(db, {
      type: "partner.application.scope.changed",
      entityId: args.applicationId,
      actor: memberActor(args.actorId),
      data: { change: "domain_added", domainId: args.domainId },
      request: args.request,
    });
    return row;
  });
}

export async function updateApplicationDomain(
  args: { id: string; data: Prisma.PartnerApplicationDomainUpdateInput } & By,
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    const row = await db.partnerApplicationDomain.update({
      where: { id: args.id },
      data: args.data,
      select: { applicationId: true, domainId: true },
    });
    await emit(db, {
      type: "partner.application.scope.changed",
      entityId: row.applicationId,
      actor: memberActor(args.actorId),
      data: { change: "domain_updated", domainId: row.domainId },
      request: args.request,
    });
  });
}

export async function removeApplicationDomain(args: { id: string } & By, tx?: EventTx): Promise<void> {
  await withEventsTx(tx, async (db) => {
    const row = await db.partnerApplicationDomain.delete({
      where: { id: args.id },
      select: { applicationId: true, domainId: true },
    });
    await emit(db, {
      type: "partner.application.scope.changed",
      entityId: row.applicationId,
      actor: memberActor(args.actorId),
      data: { change: "domain_removed", domainId: row.domainId },
      request: args.request,
    });
  });
}

export async function setApplicationDomainSpots(
  args: { applicationId: string; roles: { domainId: string; slots: number }[] } & By,
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.partnerApplicationDomain.updateMany({
      where: { applicationId: args.applicationId, domainId: { notIn: args.roles.map((r) => r.domainId) } },
      data: { expectedMembers: 0 },
    });
    for (const r of args.roles) {
      await db.partnerApplicationDomain.upsert({
        where: { applicationId_domainId: { applicationId: args.applicationId, domainId: r.domainId } },
        create: { applicationId: args.applicationId, domainId: r.domainId, expectedMembers: r.slots },
        update: { expectedMembers: r.slots },
      });
    }
    await emit(db, {
      type: "partner.application.scope.changed",
      entityId: args.applicationId,
      actor: memberActor(args.actorId),
      data: { change: "spots_set" },
      request: args.request,
    });
  });
}
