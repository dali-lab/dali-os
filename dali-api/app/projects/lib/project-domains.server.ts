import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export async function replaceProjectDomains(
  projectId: string,
  incoming: string[],
  actorId: string,
  request?: Request,
  tx?: EventTx,
) {
  const valid = incoming.length
    ? await prisma.domain.findMany({
        where: { id: { in: incoming }, active: true },
        select: { id: true },
      })
    : [];
  const ids = valid.map((d) => d.id);
  const current = (
    await prisma.projectDomain.findMany({ where: { projectId }, select: { domainId: true } })
  ).map((d) => d.domainId);
  const added = ids.filter((id) => !current.includes(id));
  const removed = current.filter((id) => !ids.includes(id));

  await withEventsTx(tx, async (db) => {
    await db.projectDomain.deleteMany({ where: { projectId } });
    if (ids.length) {
      await db.projectDomain.createMany({
        data: ids.map((domainId) => ({ projectId, domainId })),
        skipDuplicates: true,
      });
    }
    if (added.length > 0 || removed.length > 0) {
      await emit(db, {
        type: "project.domains.changed",
        entityId: projectId,
        actor: memberActor(actorId),
        data: { added, removed },
        request,
      });
    }
  });
}
