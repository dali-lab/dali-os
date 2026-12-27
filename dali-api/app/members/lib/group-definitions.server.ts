import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type Ctx = { actorId: string; request?: Request };

export async function createGroup(
  args: Ctx & { name: string; staticMemberIds: string[]; boundTermIds?: string[] },
  tx?: EventTx,
) {
  return withEventsTx(tx, async (db) => {
    const group = await db.groupDefinition.create({
      data: {
        name: args.name,
        type: "Static",
        staticMemberIds: args.staticMemberIds,
        createdById: args.actorId,
        ...(args.boundTermIds ? { boundTermIds: args.boundTermIds } : {}),
      },
    });
    await emit(db, {
      type: "group.created",
      entityId: group.id,
      actor: memberActor(args.actorId),
      data: { memberCount: args.staticMemberIds.length },
      auditMetadata: { name: args.name },
      request: args.request,
    });
    return group;
  });
}

export async function updateGroup(
  args: Ctx & { groupId: string; name?: string; staticMemberIds?: string[] },
  tx?: EventTx,
) {
  const fields: Array<"name" | "members"> = [];
  if (args.name !== undefined) fields.push("name");
  if (args.staticMemberIds !== undefined) fields.push("members");
  return withEventsTx(tx, async (db) => {
    const group = await db.groupDefinition.update({
      where: { id: args.groupId },
      data: {
        ...(args.name !== undefined ? { name: args.name } : {}),
        ...(args.staticMemberIds !== undefined ? { staticMemberIds: args.staticMemberIds } : {}),
      },
    });
    await emit(db, {
      type: "group.updated",
      entityId: args.groupId,
      actor: memberActor(args.actorId),
      data: { fields },
      auditMetadata: {
        renamed: args.name !== undefined,
        membersChanged: args.staticMemberIds !== undefined,
        ...(args.name !== undefined ? { name: args.name } : {}),
        ...(args.staticMemberIds !== undefined ? { memberCount: args.staticMemberIds.length } : {}),
      },
      request: args.request,
    });
    return group;
  });
}

export async function setGroupArchived(args: Ctx & { groupId: string; archived: boolean }, tx?: EventTx) {
  await withEventsTx(tx, async (db) => {
    await db.groupDefinition.update({
      where: { id: args.groupId },
      data: { archivedAt: args.archived ? new Date() : null },
    });
    await emit(db, {
      type: "group.updated",
      entityId: args.groupId,
      actor: memberActor(args.actorId),
      data: { fields: ["archived"] },
      auditMetadata: { archived: args.archived },
      request: args.request,
    });
  });
}

export async function deleteGroup(args: Ctx & { groupId: string; name?: string }, tx?: EventTx) {
  await withEventsTx(tx, async (db) => {
    await db.groupDefinition.delete({ where: { id: args.groupId } });
    await emit(db, {
      type: "group.deleted",
      entityId: args.groupId,
      actor: memberActor(args.actorId),
      data: {},
      auditMetadata: args.name === undefined ? {} : { name: args.name },
      request: args.request,
    });
  });
}

export async function addGroupMember(
  args: Ctx & { groupId: string; memberId: string; staticMemberIds: string[] },
  tx?: EventTx,
) {
  const next = [...args.staticMemberIds, args.memberId];
  await withEventsTx(tx, async (db) => {
    await db.groupDefinition.update({ where: { id: args.groupId }, data: { staticMemberIds: next } });
    await emit(db, {
      type: "group.member.added",
      entityId: args.groupId,
      actor: memberActor(args.actorId),
      data: { memberId: args.memberId, memberCount: next.length },
      request: args.request,
    });
  });
}

export async function removeGroupMember(
  args: Ctx & { groupId: string; memberId: string; staticMemberIds: string[] },
  tx?: EventTx,
) {
  const next = args.staticMemberIds.filter((id) => id !== args.memberId);
  await withEventsTx(tx, async (db) => {
    await db.groupDefinition.update({ where: { id: args.groupId }, data: { staticMemberIds: next } });
    await emit(db, {
      type: "group.member.removed",
      entityId: args.groupId,
      actor: memberActor(args.actorId),
      data: { memberId: args.memberId, memberCount: next.length },
      request: args.request,
    });
  });
}
