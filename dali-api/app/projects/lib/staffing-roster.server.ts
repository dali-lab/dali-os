import { prisma } from "~/lib/db.server";
import { afterCommit, emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { publishCycleChange } from "./staffing-events.server";

type Ctx = { actorId: string; request?: Request };

export async function setStaffingMentorRole(
  a: Ctx & { cycleId: string; userId: string; isMentor: boolean },
  tx?: EventTx,
): Promise<{ changed: boolean }> {
  const where = { staffingCycleId_userId: { staffingCycleId: a.cycleId, userId: a.userId } };
  const existing = await prisma.staffingMentorRole.findUnique({ where, select: { isMentor: true } });
  if (existing?.isMentor === a.isMentor) return { changed: false };
  await withEventsTx(tx, async (db) => {
    await db.staffingMentorRole.upsert({
      where,
      update: { isMentor: a.isMentor },
      create: { staffingCycleId: a.cycleId, userId: a.userId, isMentor: a.isMentor, createdById: a.actorId },
    });
    await emit(db, {
      type: "staffing.mentor_role.set",
      entityId: a.userId,
      actor: memberActor(a.actorId),
      data: { cycleId: a.cycleId, isMentor: a.isMentor },
      request: a.request,
    });
  });
  afterCommit(() => publishCycleChange(a.cycleId));
  return { changed: true };
}

type ExternalMentorKey = { cycleId: string; projectId: string; userId: string; domainId: string };

export async function addExternalMentor(a: Ctx & ExternalMentorKey, tx?: EventTx): Promise<{ id: string }> {
  const where = {
    staffingCycleId_projectId_userId_domainId: {
      staffingCycleId: a.cycleId,
      projectId: a.projectId,
      userId: a.userId,
      domainId: a.domainId,
    },
  };
  const { row, isNew } = await withEventsTx(tx, async (db) => {
    const [inserted] = await db.externalMentor.createManyAndReturn({
      data: [
        {
          staffingCycleId: a.cycleId,
          projectId: a.projectId,
          domainId: a.domainId,
          userId: a.userId,
          createdById: a.actorId,
        },
      ],
      skipDuplicates: true,
      select: { id: true },
    });
    if (!inserted) {
      const existing = await db.externalMentor.findUniqueOrThrow({ where, select: { id: true } });
      return { row: existing, isNew: false };
    }
    await emit(db, {
      type: "staffing.external_mentor.added",
      entityId: inserted.id,
      actor: memberActor(a.actorId),
      data: { cycleId: a.cycleId, projectId: a.projectId, userId: a.userId, domainId: a.domainId },
      request: a.request,
    });
    return { row: inserted, isNew: true };
  });
  if (isNew) afterCommit(() => publishCycleChange(a.cycleId));
  return row;
}

export async function removeExternalMentor(a: Ctx & { id: string }, tx?: EventTx): Promise<{ removed: boolean }> {
  const row = await prisma.externalMentor.findUnique({
    where: { id: a.id },
    select: { staffingCycleId: true, projectId: true, userId: true, domainId: true },
  });
  if (!row) return { removed: false };
  await withEventsTx(tx, async (db) => {
    await db.externalMentor.delete({ where: { id: a.id } });
    await emit(db, {
      type: "staffing.external_mentor.removed",
      entityId: a.id,
      actor: memberActor(a.actorId),
      data: { cycleId: row.staffingCycleId, projectId: row.projectId, userId: row.userId, domainId: row.domainId },
      request: a.request,
    });
  });
  afterCommit(() => publishCycleChange(row.staffingCycleId));
  return { removed: true };
}

export async function addStaffingBoardMember(
  a: Ctx & { cycleId: string; userId: string },
  tx?: EventTx,
): Promise<{ added: boolean }> {
  const added = await withEventsTx(tx, async (db) => {
    const res = await db.staffingBoardMember.createMany({
      data: [{ userId: a.userId, staffingCycleId: a.cycleId, addedById: a.actorId }],
      skipDuplicates: true,
    });
    if (res.count === 0) return false;
    await emit(db, {
      type: "staffing.board_member.added",
      entityId: a.userId,
      actor: memberActor(a.actorId),
      data: { cycleId: a.cycleId },
      request: a.request,
    });
    return true;
  });
  if (added) afterCommit(() => publishCycleChange(a.cycleId));
  return { added };
}

export async function removeStaffingBoardMember(
  a: Ctx & { cycleId: string; userId: string },
  tx?: EventTx,
): Promise<{ removed: boolean }> {
  const removed = await withEventsTx(tx, async (db) => {
    const res = await db.staffingBoardMember.deleteMany({
      where: { staffingCycleId: a.cycleId, userId: a.userId },
    });
    if (res.count === 0) return false;
    await emit(db, {
      type: "staffing.board_member.removed",
      entityId: a.userId,
      actor: memberActor(a.actorId),
      data: { cycleId: a.cycleId },
      request: a.request,
    });
    return true;
  });
  if (removed) afterCommit(() => publishCycleChange(a.cycleId));
  return { removed };
}
