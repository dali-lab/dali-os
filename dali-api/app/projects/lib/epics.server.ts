import { prisma } from "~/lib/db.server";
import { emit, memberActor, SYSTEM, withEvents, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import type { TaskStatus } from "./task-board";
import { assertOwnerOnTeam } from "./project-team.server";

export class InvalidDependencyTargetError extends Error {
  constructor() {
    super("Invalid dependency target");
    this.name = "InvalidDependencyTargetError";
  }
}

export type EpicFields = {
  title?: string;
  description?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  statusOverride?: TaskStatus | null;
  ownerId?: string | null;
  successMetric?: string | null;
  archivedAt?: Date | null;
};

type Ctx = { actorId: string; request?: Request };

export function archiveOwnerFields(
  input: { ownerId?: string | null; archived?: boolean },
  currentArchivedAt: Date | null,
): { ownerId?: string | null; archivedAt?: Date | null } {
  const out: { ownerId?: string | null; archivedAt?: Date | null } = {};
  if (input.ownerId !== undefined) out.ownerId = input.ownerId || null;
  if (input.archived !== undefined && input.archived !== Boolean(currentArchivedAt)) {
    out.archivedAt = input.archived ? new Date() : null;
  }
  return out;
}

export function archivedByData(fields: { archivedAt?: Date | null }, actorId: string): { archivedById?: string | null } {
  if (fields.archivedAt === undefined) return {};
  return { archivedById: fields.archivedAt ? actorId : null };
}

export async function createEpic(
  a: Ctx & { projectId: string; fields: EpicFields & { title: string }; position?: number },
  tx?: EventTx,
): Promise<{ id: string }> {
  let position = a.position;
  if (position === undefined) {
    const last = await prisma.epic.findFirst({
      where: { projectId: a.projectId },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    position = last ? last.position + 1 : 0;
  }
  return withEventsTx(tx, async (db) => {
    const created = await db.epic.create({
      data: {
        projectId: a.projectId,
        position,
        title: a.fields.title,
        description: a.fields.description ?? null,
        startsAt: a.fields.startsAt ?? null,
        endsAt: a.fields.endsAt ?? null,
        ...(a.fields.ownerId ? { ownerId: a.fields.ownerId } : {}),
        ...(a.fields.statusOverride ? { statusOverride: a.fields.statusOverride } : {}),
      },
      select: { id: true },
    });
    await emit(db, {
      type: "epic.created",
      entityId: created.id,
      actor: memberActor(a.actorId),
      data: { projectId: a.projectId },
      request: a.request,
    });
    return created;
  });
}

export async function updateEpic(
  a: Ctx & { epicId: string; projectId: string; fields: EpicFields; dependsOn?: string[] },
  tx?: EventTx,
): Promise<{ changed: boolean }> {
  const fieldNames: string[] = Object.keys(a.fields);
  if (a.fields.ownerId) {
    const current = await prisma.epic.findUnique({ where: { id: a.epicId }, select: { ownerId: true } });
    await assertOwnerOnTeam(a.projectId, a.fields.ownerId, { request: a.request, currentOwnerId: current?.ownerId });
  }
  let depIds: string[] | undefined;
  if (a.dependsOn !== undefined) {
    depIds = [...new Set(a.dependsOn)].filter((x) => x && x !== a.epicId);
    if (depIds.length > 0) {
      const valid = await prisma.epic.count({ where: { id: { in: depIds }, projectId: a.projectId } });
      if (valid !== depIds.length) throw new InvalidDependencyTargetError();
    }
    fieldNames.push("dependsOn");
  }
  if (fieldNames.length === 0) return { changed: false };

  await withEventsTx(tx, async (db) => {
    if (Object.keys(a.fields).length > 0) {
      await db.epic.update({ where: { id: a.epicId }, data: { ...a.fields, ...archivedByData(a.fields, a.actorId) } });
    }
    if (depIds !== undefined) {
      await db.epicDependency.deleteMany({ where: { epicId: a.epicId } });
      if (depIds.length > 0) {
        await db.epicDependency.createMany({
          data: depIds.map((dependsOnEpicId) => ({ epicId: a.epicId, dependsOnEpicId })),
        });
      }
    }
    await emit(db, {
      type: "epic.updated",
      entityId: a.epicId,
      actor: memberActor(a.actorId),
      data: { projectId: a.projectId, fields: fieldNames },
      request: a.request,
    });
  });
  return { changed: true };
}

export async function reorderEpics(
  a: Ctx & { projectId: string; epicIds: string[] },
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    for (const [index, id] of a.epicIds.entries()) {
      await db.epic.update({ where: { id }, data: { position: index } });
    }
    await emit(db, {
      type: "epic.reordered",
      entityId: a.projectId,
      actor: memberActor(a.actorId),
      data: { epicIds: a.epicIds },
      request: a.request,
    });
  });
}

export async function deleteEpic(
  a: Ctx & { epicId: string; projectId: string; title: string },
  tx?: EventTx,
): Promise<{ tasksUnlinked: number; storiesDeleted: number }> {
  return withEventsTx(tx, async (db) => {
    const unlinked = await db.task.updateMany({
      where: { epicId: a.epicId },
      data: { epicId: null, storyId: null },
    });
    const stories = await db.userStory.deleteMany({ where: { epicId: a.epicId } });
    await db.epic.delete({ where: { id: a.epicId } });
    const counts = { tasksUnlinked: unlinked.count, storiesDeleted: stories.count };
    await emit(db, {
      type: "epic.deleted",
      entityId: a.epicId,
      actor: memberActor(a.actorId),
      data: { projectId: a.projectId, ...counts },
      auditMetadata: { title: a.title },
      request: a.request,
    });
    return counts;
  });
}

export async function archiveEpicsAsSystem(projectId: string, epicIds: string[], now: Date): Promise<number> {
  return withEvents(async (tx) => {
    const res = await tx.epic.updateMany({
      where: { id: { in: epicIds }, archivedAt: null },
      data: { archivedAt: now, archivedById: null },
    });
    for (const id of epicIds) {
      await emit(tx, {
        type: "epic.updated",
        entityId: id,
        actor: SYSTEM,
        data: { projectId, fields: ["archivedAt"] },
      });
    }
    return res.count;
  });
}
