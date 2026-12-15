import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type Actor = { actorId: string; request?: Request };

export async function createMentorNoteTemplate(
  input: { name: string; contentJson?: object; isDefault: boolean } & Actor,
  tx?: EventTx,
): Promise<{ id: string }> {
  return withEventsTx(tx, async (db) => {
    if (input.isDefault) {
      await db.mentorNoteTemplate.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    }
    const created = await db.mentorNoteTemplate.create({
      data: {
        name: input.name,
        contentJson: input.contentJson ?? {},
        isDefault: input.isDefault,
        lastUpdatedBy: input.actorId,
      },
      select: { id: true },
    });
    await emit(db, {
      type: "mentorship.template.created",
      entityId: created.id,
      actor: memberActor(input.actorId),
      data: { isDefault: input.isDefault },
      request: input.request,
    });
    return created;
  });
}

export async function updateMentorNoteTemplate(
  input: { id: string; name?: string; isDefault?: boolean } & Actor,
  tx?: EventTx,
): Promise<void> {
  const data = {
    lastUpdatedBy: input.actorId,
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
  };
  await withEventsTx(tx, async (db) => {
    if (input.isDefault === true) {
      await db.mentorNoteTemplate.updateMany({
        where: { isDefault: true, NOT: { id: input.id } },
        data: { isDefault: false },
      });
    }
    await db.mentorNoteTemplate.update({ where: { id: input.id }, data });
    await emit(db, {
      type: "mentorship.template.updated",
      entityId: input.id,
      actor: memberActor(input.actorId),
      data: { fields: Object.keys(data).filter((k) => k !== "lastUpdatedBy") },
      request: input.request,
    });
  });
}

export async function deleteMentorNoteTemplate(input: { id: string } & Actor, tx?: EventTx): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.mentorNoteTemplate.delete({ where: { id: input.id } });
    await emit(db, {
      type: "mentorship.template.deleted",
      entityId: input.id,
      actor: memberActor(input.actorId),
      data: {},
      request: input.request,
    });
  });
}
