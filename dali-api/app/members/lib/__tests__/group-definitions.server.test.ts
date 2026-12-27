import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  addGroupMember,
  createGroup,
  deleteGroup,
  removeGroupMember,
  setGroupArchived,
  updateGroup,
} from "../group-definitions.server";

const db = prisma as any;
const request = new Request("http://x");
const actor = { kind: "member", userId: "admin" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.groupDefinition = {
    create: vi.fn().mockResolvedValue({ id: "g1", name: "Crew" }),
    update: vi.fn().mockResolvedValue({ id: "g1" }),
    delete: vi.fn().mockResolvedValue({ id: "g1" }),
  };
});

describe("createGroup", () => {
  it("creates a Static group and emits group.created with the name only in the audit", async () => {
    await createGroup({ name: "Crew", staticMemberIds: ["a", "b"], boundTermIds: ["t1"], actorId: "admin", request });
    expect(db.groupDefinition.create).toHaveBeenCalledWith({
      data: { name: "Crew", type: "Static", staticMemberIds: ["a", "b"], createdById: "admin", boundTermIds: ["t1"] },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "group.created",
      entityId: "g1",
      actor,
      data: { memberCount: 2 },
      auditMetadata: { name: "Crew" },
      request,
    });
  });

  it("leaves boundTermIds out when not given", async () => {
    await createGroup({ name: "Crew", staticMemberIds: ["a"], actorId: "admin" });
    expect(db.groupDefinition.create.mock.calls[0][0].data).not.toHaveProperty("boundTermIds");
  });

  it("emits nothing when the write throws", async () => {
    db.groupDefinition.create.mockRejectedValue(new Error("boom"));
    await expect(createGroup({ name: "Crew", staticMemberIds: ["a"], actorId: "admin" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { ...db, groupDefinition: db.groupDefinition };
    await createGroup({ name: "Crew", staticMemberIds: ["a"], actorId: "admin" }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });
});

describe("updateGroup", () => {
  it("writes only the fields sent and names them in the event", async () => {
    await updateGroup({ groupId: "g1", name: "New", staticMemberIds: ["a"], actorId: "admin", request });
    expect(db.groupDefinition.update).toHaveBeenCalledWith({
      where: { id: "g1" },
      data: { name: "New", staticMemberIds: ["a"] },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "group.updated",
      entityId: "g1",
      actor,
      data: { fields: ["name", "members"] },
      auditMetadata: { renamed: true, membersChanged: true, name: "New", memberCount: 1 },
      request,
    });
  });

  it("a members-only update omits the name", async () => {
    await updateGroup({ groupId: "g1", staticMemberIds: ["a", "b"], actorId: "admin" });
    expect(db.groupDefinition.update.mock.calls[0][0].data).toEqual({ staticMemberIds: ["a", "b"] });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { fields: ["members"] } });
  });
});

describe("setGroupArchived", () => {
  it("stamps archivedAt and emits group.updated with archived", async () => {
    await setGroupArchived({ groupId: "g1", archived: true, actorId: "admin" });
    expect(db.groupDefinition.update.mock.calls[0][0].data.archivedAt).toBeInstanceOf(Date);
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      type: "group.updated",
      data: { fields: ["archived"] },
      auditMetadata: { archived: true },
    });
  });

  it("clears archivedAt on unarchive", async () => {
    await setGroupArchived({ groupId: "g1", archived: false, actorId: "admin" });
    expect(db.groupDefinition.update.mock.calls[0][0].data).toEqual({ archivedAt: null });
  });
});

describe("deleteGroup", () => {
  it("deletes and emits group.deleted, carrying the name in the audit", async () => {
    await deleteGroup({ groupId: "g1", name: "Crew", actorId: "admin", request });
    expect(db.groupDefinition.delete).toHaveBeenCalledWith({ where: { id: "g1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "group.deleted",
      entityId: "g1",
      actor,
      data: {},
      auditMetadata: { name: "Crew" },
      request,
    });
  });

  it("emits nothing when the delete throws", async () => {
    db.groupDefinition.delete.mockRejectedValue(new Error("boom"));
    await expect(deleteGroup({ groupId: "g1", actorId: "admin" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("group members", () => {
  it("addGroupMember appends and emits group.member.added with the new count", async () => {
    await addGroupMember({ groupId: "g1", memberId: "c", staticMemberIds: ["a", "b"], actorId: "admin", request });
    expect(db.groupDefinition.update).toHaveBeenCalledWith({ where: { id: "g1" }, data: { staticMemberIds: ["a", "b", "c"] } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "group.member.added",
      entityId: "g1",
      actor,
      data: { memberId: "c", memberCount: 3 },
      request,
    });
  });

  it("removeGroupMember filters and emits group.member.removed", async () => {
    await removeGroupMember({ groupId: "g1", memberId: "b", staticMemberIds: ["a", "b"], actorId: "admin", request });
    expect(db.groupDefinition.update).toHaveBeenCalledWith({ where: { id: "g1" }, data: { staticMemberIds: ["a"] } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "group.member.removed",
      entityId: "g1",
      actor,
      data: { memberId: "b", memberCount: 1 },
      request,
    });
  });
});
