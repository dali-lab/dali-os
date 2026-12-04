import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export async function replaceProjectTerms(
  projectId: string,
  incoming: string[],
  actorId: string,
  request?: Request,
  tx?: EventTx,
) {
  const valid = incoming.length
    ? await prisma.term.findMany({
        where: { id: { in: incoming } },
        select: { id: true },
      })
    : [];
  const ids = valid.map((t) => t.id);
  const current = (await prisma.projectTerm.findMany({ where: { projectId }, select: { termId: true } })).map(
    (t) => t.termId,
  );
  const added = ids.filter((id) => !current.includes(id));
  const removed = current.filter((id) => !ids.includes(id));

  await withEventsTx(tx, async (db) => {
    await db.projectTerm.deleteMany({ where: { projectId, termId: { notIn: ids } } });
    if (ids.length) {
      await db.projectTerm.createMany({
        data: ids.map((termId) => ({ projectId, termId })),
        skipDuplicates: true,
      });
    }
    if (added.length > 0 || removed.length > 0) {
      await emit(db, {
        type: "project.terms.changed",
        entityId: projectId,
        actor: memberActor(actorId),
        data: { added, removed },
        request,
      });
    }
  });
}
