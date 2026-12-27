import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type Ctx = { userId: string; actorId?: string };

export async function createWorkExperience(
  args: Ctx & { data: Omit<Prisma.WorkExperienceUncheckedCreateInput, "userId"> },
  tx?: EventTx,
) {
  await withEventsTx(tx, async (db) => {
    await db.workExperience.create({ data: { ...args.data, userId: args.userId } });
    await emit(db, {
      type: "member.work_experience.changed",
      entityId: args.userId,
      actor: memberActor(args.actorId ?? args.userId),
      data: { change: "created", count: 1 },
    });
  });
}

export async function importWorkExperiences(
  args: Ctx & { rows: Prisma.WorkExperienceCreateManyInput[] },
  tx?: EventTx,
) {
  await withEventsTx(tx, async (db) => {
    await db.workExperience.createMany({ data: args.rows });
    await emit(db, {
      type: "member.work_experience.changed",
      entityId: args.userId,
      actor: memberActor(args.actorId ?? args.userId),
      data: { change: "imported", count: args.rows.length },
    });
  });
}

export async function updateWorkExperience(
  args: Ctx & { where: Prisma.WorkExperienceWhereInput; data: Prisma.WorkExperienceUpdateManyMutationInput },
  tx?: EventTx,
) {
  await withEventsTx(tx, async (db) => {
    const { count } = await db.workExperience.updateMany({
      where: { ...args.where, userId: args.userId },
      data: args.data,
    });
    if (count === 0) return;
    await emit(db, {
      type: "member.work_experience.changed",
      entityId: args.userId,
      actor: memberActor(args.actorId ?? args.userId),
      data: { change: "updated", count },
    });
  });
}

export async function deleteWorkExperience(args: Ctx & { experienceId: string }, tx?: EventTx) {
  await withEventsTx(tx, async (db) => {
    const { count } = await db.workExperience.deleteMany({ where: { id: args.experienceId, userId: args.userId } });
    if (count === 0) return;
    await emit(db, {
      type: "member.work_experience.changed",
      entityId: args.userId,
      actor: memberActor(args.actorId ?? args.userId),
      data: { change: "deleted", count },
    });
  });
}
