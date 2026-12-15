import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import type { Level } from "~/lib/level";

type Ctx = { actorId: string; request?: Request };

type AssignmentKey = { userId: string; projectId: string; termId: string; domainId: string };

export async function upsertProjectAssignment(
  db: EventTx,
  a: Ctx & AssignmentKey & { level: Level },
): Promise<"created" | "level_changed" | "unchanged"> {
  const where = {
    userId_projectId_termId_domainId: {
      userId: a.userId,
      projectId: a.projectId,
      termId: a.termId,
      domainId: a.domainId,
    },
  };
  const existing = await db.projectAssignment.findUnique({ where, select: { id: true, level: true } });
  const actor = memberActor(a.actorId);
  const base = { projectId: a.projectId, userId: a.userId, termId: a.termId, domainId: a.domainId };
  if (!existing) {
    const created = await db.projectAssignment.create({
      data: { ...base, level: a.level },
      select: { id: true },
    });
    await emit(db, {
      type: "project.assignment.created",
      entityId: created.id,
      actor,
      data: { ...base, level: a.level },
      request: a.request,
    });
    return "created";
  }
  if (existing.level === a.level) return "unchanged";
  await db.projectAssignment.update({ where: { id: existing.id }, data: { level: a.level } });
  await emit(db, {
    type: "project.assignment.level_changed",
    entityId: existing.id,
    actor,
    data: { ...base, from: existing.level, to: a.level },
    request: a.request,
  });
  return "level_changed";
}

export async function removeProjectAssignments(
  where: Prisma.ProjectAssignmentWhereInput,
  ctx: Ctx,
  tx?: EventTx,
): Promise<number> {
  return withEventsTx(tx, async (db) => {
    const rows = await db.projectAssignment.findMany({
      where,
      select: { id: true, userId: true, projectId: true, termId: true, domainId: true, level: true },
    });
    if (rows.length === 0) return 0;
    await db.projectAssignment.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    for (const r of rows) {
      await emit(db, {
        type: "project.assignment.removed",
        entityId: r.id,
        actor: memberActor(ctx.actorId),
        data: { projectId: r.projectId, userId: r.userId, termId: r.termId, domainId: r.domainId, level: r.level },
        request: ctx.request,
      });
    }
    return rows.length;
  });
}

export async function changeProjectAssignmentLevels(
  where: Prisma.ProjectAssignmentWhereInput,
  level: Level,
  ctx: Ctx,
  tx?: EventTx,
): Promise<number> {
  return withEventsTx(tx, async (db) => {
    const rows = await db.projectAssignment.findMany({
      where: { AND: [where, { level: { not: level } }] },
      select: { id: true, userId: true, projectId: true, termId: true, domainId: true, level: true },
    });
    if (rows.length === 0) return 0;
    await db.projectAssignment.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { level } });
    for (const r of rows) {
      await emit(db, {
        type: "project.assignment.level_changed",
        entityId: r.id,
        actor: memberActor(ctx.actorId),
        data: { projectId: r.projectId, userId: r.userId, termId: r.termId, domainId: r.domainId, from: r.level, to: level },
        request: ctx.request,
      });
    }
    return rows.length;
  });
}
