import type { Prisma } from "~/generated/prisma/client";
import { emit, emitMany, MAX_EMIT_MANY, memberActor, SYSTEM, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export type DomainApplicationChange =
  | "created"
  | "selected"
  | "deselected"
  | "challenge_changed"
  | "continued_interest_reused"
  | "continued_interest_cleared";

type By = { cycleId: string; actorId?: string | null; request?: Request };

const actorFor = (actorId?: string | null) => (actorId ? memberActor(actorId) : SYSTEM);

export async function createDomainApplication(
  args: { data: Prisma.DomainApplicationUncheckedCreateInput; change: DomainApplicationChange } & By,
  tx?: EventTx,
): Promise<string> {
  return withEventsTx(tx, async (db) => {
    const row = await db.domainApplication.create({ data: args.data, select: { id: true } });
    await emit(db, {
      type: "hiring.domain_application.updated",
      entityId: row.id,
      actor: actorFor(args.actorId),
      data: { cycleId: args.cycleId, change: args.change },
      request: args.request,
    });
    return row.id;
  });
}

export async function updateDomainApplication(
  args: { id: string; data: Prisma.DomainApplicationUncheckedUpdateInput; change: DomainApplicationChange } & By,
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.domainApplication.update({ where: { id: args.id }, data: args.data });
    await emit(db, {
      type: "hiring.domain_application.updated",
      entityId: args.id,
      actor: actorFor(args.actorId),
      data: { cycleId: args.cycleId, change: args.change },
      request: args.request,
    });
  });
}

export async function updateDomainApplications(
  args: { ids: string[]; data: Prisma.DomainApplicationUncheckedUpdateManyInput; change: DomainApplicationChange } & By,
  tx?: EventTx,
): Promise<void> {
  if (args.ids.length === 0) return;
  await withEventsTx(tx, async (db) => {
    await db.domainApplication.updateMany({ where: { id: { in: args.ids } }, data: args.data });
    for (let i = 0; i < args.ids.length; i += MAX_EMIT_MANY) {
      await emitMany(
        db,
        args.ids.slice(i, i + MAX_EMIT_MANY).map((id) => ({
          type: "hiring.domain_application.updated" as const,
          entityId: id,
          actor: actorFor(args.actorId),
          data: { cycleId: args.cycleId, change: args.change },
          request: args.request,
        })),
      );
    }
  });
}
