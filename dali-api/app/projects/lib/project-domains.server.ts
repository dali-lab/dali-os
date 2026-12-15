import { prisma } from "~/lib/db.server";
import {
  emit,
  emitMany,
  MAX_EMIT_MANY,
  memberActor,
  withEventsTx,
  type EventTx,
} from "~/lib/events/emit.server";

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

export type DomainScopeWrite = { domainId: string; termId: string; scope: string };

export async function setProjectDomainScopes(
  projectId: string,
  writes: DomainScopeWrite[],
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<number> {
  const existing = await prisma.projectDomainScope.findMany({
    where: { projectId },
    select: { domainId: true, termId: true, scope: true },
  });
  const current = new Map(existing.map((r) => [`${r.domainId}:${r.termId}`, r.scope]));
  const changed = writes.filter((w) => (current.get(`${w.domainId}:${w.termId}`) ?? "") !== w.scope);
  if (changed.length === 0) return 0;

  await withEventsTx(tx, async (db) => {
    for (const { domainId, termId, scope } of changed) {
      if (scope === "") {
        await db.projectDomainScope.deleteMany({ where: { projectId, domainId, termId } });
      } else {
        await db.projectDomainScope.upsert({
          where: { projectId_domainId_termId: { projectId, domainId, termId } },
          update: { scope, updatedById: actorId },
          create: { projectId, domainId, termId, scope, updatedById: actorId },
        });
      }
    }
    for (let i = 0; i < changed.length; i += MAX_EMIT_MANY) {
      await emitMany(
        db,
        changed.slice(i, i + MAX_EMIT_MANY).map((w) => ({
          type: "project.domain_scope.set" as const,
          entityId: projectId,
          actor: memberActor(actorId),
          data: { domainId: w.domainId, termId: w.termId, cleared: w.scope === "" },
          request,
        })),
      );
    }
  });
  return changed.length;
}
