import { describe, expect, it } from "vitest";

import { prisma } from "~/lib/db.server";
import { createGroup, deleteGroup } from "~/members/lib/group-definitions.server";
import { setAdminAccess } from "../lib/member-roles.server";

describe("member role and group events (real database)", () => {
  it("writes the admin row, the event and the audit row together", async () => {
    const actor = await prisma.user.create({ data: { firstName: "Grace", lastName: "Hopper" } });
    const target = await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace" } });

    await setAdminAccess({ userId: target.id, value: true, actorId: actor.id });

    expect(await prisma.adminMembership.count({ where: { userId: target.id } })).toBe(1);
    const events = await prisma.event.findMany({ where: { type: "member.role.changed" } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entityId: target.id, actorId: actor.id, data: { before: [], after: ["Admin"] } });
    const audit = await prisma.auditLog.findMany({ where: { action: "role.change" } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ userId: actor.id, targetId: target.id, metadata: { targetUserId: target.id } });
  });

  it("emits nothing when the role already matches", async () => {
    const actor = await prisma.user.create({ data: { firstName: "Grace", lastName: "Hopper" } });
    const target = await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace" } });
    await setAdminAccess({ userId: target.id, value: true, actorId: actor.id });
    await setAdminAccess({ userId: target.id, value: true, actorId: actor.id });
    expect(await prisma.event.count({ where: { type: "member.role.changed" } })).toBe(1);
  });

  it("keeps the group name out of the event but in the audit row, and records its deletion", async () => {
    const actor = await prisma.user.create({ data: { firstName: "Grace", lastName: "Hopper" } });
    const group = await createGroup({ name: "Crew", staticMemberIds: [actor.id], actorId: actor.id });
    const created = await prisma.event.findFirstOrThrow({ where: { type: "group.created" } });
    expect(created.data).toEqual({ memberCount: 1 });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "group.create" } });
    expect(audit.metadata).toMatchObject({ name: "Crew", memberCount: 1 });

    await deleteGroup({ groupId: group.id, name: "Crew", actorId: actor.id });
    expect(await prisma.groupDefinition.count({ where: { id: group.id } })).toBe(0);
    expect(await prisma.event.count({ where: { type: "group.deleted" } })).toBe(1);
  });
});
