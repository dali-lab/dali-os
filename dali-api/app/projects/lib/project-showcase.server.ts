import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export async function saveProjectShowcase(
  args: {
    projectId: string;
    actorId: string;
    data: Record<string, unknown>;
    request?: Request;
    via?: string;
  },
  tx?: EventTx,
) {
  const { projectId, actorId, data } = args;
  const existing = await prisma.projectShowcase.findUnique({ where: { projectId }, select: { status: true } });
  const fields = Object.keys(data).filter((k) => k !== "status");
  const nextStatus = typeof data.status === "string" ? data.status : null;
  const actor = memberActor(actorId);

  return withEventsTx(tx, async (db) => {
    const row = await db.projectShowcase.upsert({
      where: { projectId },
      create: { projectId, updatedById: actorId, ...data },
      update: { updatedById: actorId, ...data },
      select: { status: true },
    });
    if (fields.length > 0) {
      await emit(db, { type: "project.showcase.updated", entityId: projectId, actor, data: { fields }, request: args.request });
    }
    const from = existing?.status ?? "NotStarted";
    if (nextStatus !== null && nextStatus !== from) {
      await emit(db, {
        type: "project.showcase.status.changed",
        entityId: projectId,
        actor,
        data: { from, to: nextStatus },
        auditMetadata: { projectId, status: nextStatus, ...(args.via ? { via: args.via } : {}) },
        request: args.request,
      });
    }
    return row;
  });
}
