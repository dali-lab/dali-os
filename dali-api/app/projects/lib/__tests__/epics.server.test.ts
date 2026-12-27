import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  createEpic,
  deleteEpic,
  InvalidDependencyTargetError,
  reorderEpics,
  updateEpic,
} from "../epics.server";

const db = prisma as any;
const actor = { kind: "member", userId: "u1" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.epic.findFirst.mockResolvedValue({ position: 4 });
  db.epic.create.mockResolvedValue({ id: "e1" });
  db.epic.update.mockResolvedValue({});
  db.epic.count.mockResolvedValue(0);
  db.epicDependency.deleteMany.mockResolvedValue({ count: 0 });
  db.epicDependency.createMany.mockResolvedValue({ count: 0 });
  db.task.updateMany.mockResolvedValue({ count: 3 });
  db.userStory.deleteMany.mockResolvedValue({ count: 2 });
  db.epic.delete.mockResolvedValue({});
});

describe("createEpic", () => {
  it("appends after the last position and emits epic.created", async () => {
    const out = await createEpic({ projectId: "p1", fields: { title: "Launch" }, actorId: "u1" });
    expect(out).toEqual({ id: "e1" });
    expect(db.epic.create.mock.calls[0][0].data).toMatchObject({ projectId: "p1", title: "Launch", position: 5 });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "epic.created",
      entityId: "e1",
      actor,
      data: { projectId: "p1" },
      request: undefined,
    });
  });

  it("uses the given position without looking one up", async () => {
    await createEpic({ projectId: "p1", fields: { title: "A" }, position: 0, actorId: "u1" });
    expect(db.epic.findFirst).not.toHaveBeenCalled();
    expect(db.epic.create.mock.calls[0][0].data.position).toBe(0);
  });

  it("uses a passed tx instead of opening one", async () => {
    const tx = { epic: { create: vi.fn().mockResolvedValue({ id: "e2" }) } } as any;
    await createEpic({ projectId: "p1", fields: { title: "A" }, position: 0, actorId: "u1" }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.epic.create).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: "e2" }));
  });

  it("emits nothing when the insert throws", async () => {
    db.epic.create.mockRejectedValue(new Error("boom"));
    await expect(createEpic({ projectId: "p1", fields: { title: "A" }, actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("updateEpic", () => {
  it("writes the fields and emits the changed field names", async () => {
    const out = await updateEpic({
      epicId: "e1",
      projectId: "p1",
      fields: { title: "New", description: null },
      actorId: "u1",
    });
    expect(out).toEqual({ changed: true });
    expect(db.epic.update).toHaveBeenCalledWith({ where: { id: "e1" }, data: { title: "New", description: null } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "epic.updated",
      entityId: "e1",
      actor,
      data: { projectId: "p1", fields: ["title", "description"] },
      request: undefined,
    });
  });

  it("records the actor as the archiver and clears it on restore, emitting only archivedAt", async () => {
    const at = new Date("2026-11-30T12:00:00.000Z");
    await updateEpic({ epicId: "e1", projectId: "p1", fields: { archivedAt: at }, actorId: "u1" });
    expect(db.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { archivedAt: at, archivedById: "u1" } });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { fields: ["archivedAt"] } });
    await updateEpic({ epicId: "e1", projectId: "p1", fields: { archivedAt: null }, actorId: "u1" });
    expect(db.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { archivedAt: null, archivedById: null } });
  });

  it("does nothing and emits nothing when there is nothing to change", async () => {
    expect(await updateEpic({ epicId: "e1", projectId: "p1", fields: {}, actorId: "u1" })).toEqual({ changed: false });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("replaces dependencies, de-duplicating and dropping self-edges, in one transaction", async () => {
    db.epic.count.mockResolvedValue(2);
    await updateEpic({
      epicId: "e1",
      projectId: "p1",
      fields: {},
      dependsOn: ["e2", "e3", "e2", "e1", ""],
      actorId: "u1",
    });
    expect(db.epic.count).toHaveBeenCalledWith({ where: { id: { in: ["e2", "e3"] }, projectId: "p1" } });
    expect(db.epic.update).not.toHaveBeenCalled();
    expect(db.epicDependency.deleteMany).toHaveBeenCalledWith({ where: { epicId: "e1" } });
    expect(db.epicDependency.createMany).toHaveBeenCalledWith({
      data: [
        { epicId: "e1", dependsOnEpicId: "e2" },
        { epicId: "e1", dependsOnEpicId: "e3" },
      ],
    });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { projectId: "p1", fields: ["dependsOn"] } });
  });

  it("clears every edge for an empty list without a validity lookup", async () => {
    await updateEpic({ epicId: "e1", projectId: "p1", fields: {}, dependsOn: [], actorId: "u1" });
    expect(db.epic.count).not.toHaveBeenCalled();
    expect(db.epicDependency.deleteMany).toHaveBeenCalled();
    expect(db.epicDependency.createMany).not.toHaveBeenCalled();
  });

  it("rejects a target outside the project and writes and emits nothing", async () => {
    db.epic.count.mockResolvedValue(1);
    await expect(
      updateEpic({ epicId: "e1", projectId: "p1", fields: { title: "x" }, dependsOn: ["e2", "other"], actorId: "u1" }),
    ).rejects.toBeInstanceOf(InvalidDependencyTargetError);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.epic.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("does not emit when the write throws", async () => {
    db.epic.update.mockRejectedValue(new Error("boom"));
    await expect(updateEpic({ epicId: "e1", projectId: "p1", fields: { title: "x" }, actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("reorderEpics", () => {
  it("writes each index as the position and emits one epic.reordered for the project", async () => {
    await reorderEpics({ projectId: "p1", epicIds: ["b", "a"], actorId: "u1" });
    expect(db.epic.update.mock.calls.map((c: any[]) => c[0])).toEqual([
      { where: { id: "b" }, data: { position: 0 } },
      { where: { id: "a" }, data: { position: 1 } },
    ]);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "epic.reordered",
      entityId: "p1",
      actor,
      data: { epicIds: ["b", "a"] },
      request: undefined,
    });
  });
});

describe("deleteEpic", () => {
  it("unlinks tasks, deletes stories and the epic, and emits with counts and the audit title", async () => {
    const request = new Request("http://localhost/x");
    const out = await deleteEpic({ epicId: "e1", projectId: "p1", title: "Build", actorId: "u1", request });
    expect(out).toEqual({ tasksUnlinked: 3, storiesDeleted: 2 });
    expect(db.task.updateMany).toHaveBeenCalledWith({ where: { epicId: "e1" }, data: { epicId: null, storyId: null } });
    expect(db.userStory.deleteMany).toHaveBeenCalledWith({ where: { epicId: "e1" } });
    expect(db.epic.delete).toHaveBeenCalledWith({ where: { id: "e1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "epic.deleted",
      entityId: "e1",
      actor,
      data: { projectId: "p1", tasksUnlinked: 3, storiesDeleted: 2 },
      auditMetadata: { title: "Build" },
      request,
    });
  });

  it("does not emit when the delete throws", async () => {
    db.epic.delete.mockRejectedValue(new Error("boom"));
    await expect(deleteEpic({ epicId: "e1", projectId: "p1", title: "Build", actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
