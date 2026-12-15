import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export async function updatePartnerApplication(
  applicationId: string,
  data: Prisma.PartnerApplicationUncheckedUpdateManyInput,
  ctx: { actorUserId: string; request?: Request },
  tx?: EventTx,
): Promise<boolean> {
  const fields = Object.keys(data).sort();
  return withEventsTx(tx, async (db) => {
    const { count } = await db.partnerApplication.updateMany({ where: { id: applicationId }, data });
    if (count === 0) return false;
    if (fields.length > 0) {
      await emit(db, {
        type: "partner.application.updated",
        entityId: applicationId,
        actor: memberActor(ctx.actorUserId),
        data: { fields },
        request: ctx.request,
      });
    }
    return true;
  });
}
