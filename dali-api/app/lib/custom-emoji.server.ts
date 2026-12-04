import { emit, memberActor, withEvents } from "~/lib/events/emit.server";

export async function addCustomEmoji(
  input: { name: string; imageKey: string; addedById: string },
  request?: Request,
) {
  return withEvents(async (tx) => {
    const created = await tx.customEmoji.create({ data: input, select: { id: true } });
    await emit(tx, {
      type: "custom_emoji.created",
      entityId: created.id,
      actor: memberActor(input.addedById),
      data: { name: input.name },
      request,
    });
    return created;
  });
}

export async function deleteCustomEmoji(id: string, viewer: { userId: string; core: boolean }, request?: Request) {
  return withEvents(async (tx) => {
    const removed = await tx.customEmoji.updateManyAndReturn({
      where: { id, deletedAt: null, ...(viewer.core ? {} : { addedById: viewer.userId }) },
      data: { deletedAt: new Date() },
      select: { id: true },
    });
    if (removed.length === 0) return false;
    await emit(tx, {
      type: "custom_emoji.deleted",
      entityId: id,
      actor: memberActor(viewer.userId),
      data: {},
      request,
    });
    return true;
  });
}
