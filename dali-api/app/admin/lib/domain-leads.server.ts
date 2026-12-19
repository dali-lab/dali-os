import { DOMAIN_LEAD_INCLUDE } from "~/admin/lib/domain-lead-shape";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type Ctx = { actorId: string; request?: Request };

export async function addDomainLead(
  args: Ctx & { userId: string; domainId: string; termId: string },
  tx?: EventTx,
) {
  const key = { userId_domainId_termId: { userId: args.userId, domainId: args.domainId, termId: args.termId } };
  return withEventsTx(tx, async (db) => {
    const existing = await db.domainLeadAssignment.findUnique({ where: key, select: { id: true } });
    const assignment = await db.domainLeadAssignment.upsert({
      where: key,
      update: {},
      create: { userId: args.userId, domainId: args.domainId, termId: args.termId },
      include: DOMAIN_LEAD_INCLUDE,
    });
    if (!existing) {
      await emit(db, {
        type: "domain.lead.assigned",
        entityId: assignment.id,
        actor: memberActor(args.actorId),
        data: { userId: args.userId, domainId: args.domainId, termId: args.termId },
        auditTargetId: args.userId,
        request: args.request,
      });
    }
    return assignment;
  });
}

export async function removeDomainLead(args: Ctx & { assignmentId: string }, tx?: EventTx) {
  return withEventsTx(tx, async (db) => {
    const removed = await db.domainLeadAssignment.delete({ where: { id: args.assignmentId } });
    await emit(db, {
      type: "domain.lead.removed",
      entityId: args.assignmentId,
      actor: memberActor(args.actorId),
      data: { userId: removed.userId, domainId: removed.domainId, termId: removed.termId },
      auditTargetId: removed.userId,
      request: args.request,
    });
    return removed;
  });
}
