import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));

import { prisma, Prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { InvalidDependencyTargetError } from "../epics.server";
import { createStory, deleteStory, updateStory } from "../stories.server";
import { createStoryComment, deleteStoryComment, updateStoryComment } from "../story-comments.server";

const db = prisma as any;
const actor = { kind: "member", userId: "u1" };
const row = { id: "c1", body: "hi", createdAt: new Date(), author: {} };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.userStory.findFirst.mockResolvedValue({ position: 1 });
  db.userStory.create.mockResolvedValue({ id: "s1" });
  db.userStory.update.mockResolvedValue({});
  db.userStory.delete.mockResolvedValue({});
  db.userStory.count.mockResolvedValue(0);
  db.userStoryDependency.deleteMany.mockResolvedValue({ count: 0 });
  db.userStoryDependency.createMany.mockResolvedValue({ count: 0 });
  db.task.updateMany.mockResolvedValue({ count: 0 });
  db.storyComment.create.mockResolvedValue(row);
  db.storyComment.update.mockResolvedValue(row);
  db.storyComment.delete.mockResolvedValue({});
});

describe("createStory", () => {
  it("appends after the last position and emits story.created", async () => {
    const out = await createStory({ epicId: "e1", projectId: "p1", fields: { title: "S" }, actorId: "u1" });
    expect(out).toEqual({ id: "s1" });
    expect(db.userStory.create.mock.calls[0][0].data).toMatchObject({ epicId: "e1", title: "S", position: 2 });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "story.created",
      entityId: "s1",
      actor,
      data: { projectId: "p1", epicId: "e1" },
      request: undefined,
    });
  });

  it("stores statusOverride only when given", async () => {
    await createStory({ epicId: "e1", projectId: "p1", fields: { title: "S" }, position: 0, actorId: "u1" });
    expect(db.userStory.create.mock.calls[0][0].data).not.toHaveProperty("statusOverride");
    await createStory({
      epicId: "e1",
      projectId: "p1",
      fields: { title: "S", statusOverride: "Done" },
      position: 0,
      actorId: "u1",
    });
    expect(db.userStory.create.mock.calls[1][0].data.statusOverride).toBe("Done");
  });

  it("uses a passed tx and emits nothing when the insert throws", async () => {
    const tx = {
      epic: { findUnique: vi.fn().mockResolvedValue(null) },
      userStory: { create: vi.fn().mockResolvedValue({ id: "s2" }) },
    } as any;
    await createStory({ epicId: "e1", projectId: "p1", fields: { title: "S" }, position: 0, actorId: "u1" }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: "s2" }));
    vi.mocked(emit).mockClear();
    db.userStory.create.mockRejectedValue(new Error("boom"));
    await expect(createStory({ epicId: "e1", projectId: "p1", fields: { title: "S" }, actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("updateStory", () => {
  it("writes fields and emits their names", async () => {
    expect(await updateStory({ storyId: "s1", projectId: "p1", fields: { title: "T", notes: null }, actorId: "u1" })).toEqual({
      changed: true,
    });
    expect(db.userStory.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { title: "T", notes: null } });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      type: "story.updated",
      entityId: "s1",
      data: { projectId: "p1", fields: ["title", "notes"] },
    });
  });

  it("stores a checklist, or the JSON null sentinel when it is empty", async () => {
    await updateStory({ storyId: "s1", projectId: "p1", fields: {}, checklist: [{ text: "a", done: true }], actorId: "u1" });
    expect(db.userStory.update.mock.calls[0][0].data).toEqual({ checklist: [{ text: "a", done: true }] });
    await updateStory({ storyId: "s1", projectId: "p1", fields: {}, checklist: [], actorId: "u1" });
    expect(db.userStory.update.mock.calls[1][0].data.checklist).toBe(Prisma.JsonNull);
    expect(vi.mocked(emit).mock.calls[1]![1]).toMatchObject({ data: { fields: ["checklist"] } });
  });

  it("records the actor as the archiver and clears it on restore, emitting only archivedAt", async () => {
    const at = new Date("2026-11-30T12:00:00.000Z");
    await updateStory({ storyId: "s1", projectId: "p1", fields: { archivedAt: at }, actorId: "u1" });
    expect(db.userStory.update).toHaveBeenLastCalledWith({ where: { id: "s1" }, data: { archivedAt: at, archivedById: "u1" } });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { fields: ["archivedAt"] } });
    await updateStory({ storyId: "s1", projectId: "p1", fields: { archivedAt: null }, actorId: "u1" });
    expect(db.userStory.update).toHaveBeenLastCalledWith({ where: { id: "s1" }, data: { archivedAt: null, archivedById: null } });
  });

  it("emits nothing when there is nothing to change", async () => {
    expect(await updateStory({ storyId: "s1", projectId: "p1", fields: {}, actorId: "u1" })).toEqual({ changed: false });
    expect(emit).not.toHaveBeenCalled();
  });

  it("replaces dependencies once and validates targets against the story's epic", async () => {
    db.userStory.findUnique.mockResolvedValue({ epicId: "e1", ownerId: null, checklist: null });
    db.userStory.count.mockResolvedValue(2);
    await updateStory({ storyId: "s1", projectId: "p1", fields: {}, dependsOn: ["a", "b", "a", "s1"], actorId: "u1" });
    expect(db.userStory.count).toHaveBeenCalledWith({ where: { id: { in: ["a", "b"] }, epicId: "e1" } });
    expect(db.userStoryDependency.createMany).toHaveBeenCalledWith({
      data: [
        { storyId: "s1", dependsOnStoryId: "a" },
        { storyId: "s1", dependsOnStoryId: "b" },
      ],
    });
  });

  it("rejects a bad target before writing anything", async () => {
    db.userStory.count.mockResolvedValue(0);
    await expect(
      updateStory({ storyId: "s1", projectId: "p1", fields: { title: "T" }, dependsOn: ["x"], actorId: "u1" }),
    ).rejects.toBeInstanceOf(InvalidDependencyTargetError);
    expect(db.userStory.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("deleteStory", () => {
  it("unlinks tasks, deletes and emits story.deleted", async () => {
    await deleteStory({ storyId: "s1", projectId: "p1", actorId: "u1" });
    expect(db.task.updateMany).toHaveBeenCalledWith({ where: { storyId: "s1" }, data: { storyId: null } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "story.deleted",
      entityId: "s1",
      actor,
      data: { projectId: "p1" },
      request: undefined,
    });
  });

  it("does not emit when the delete throws", async () => {
    db.userStory.delete.mockRejectedValue(new Error("boom"));
    await expect(deleteStory({ storyId: "s1", projectId: "p1", actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("story comments", () => {
  const base = { storyId: "s1", projectId: "p1", actorId: "u1" };

  it("emits created, updated and deleted against the story", async () => {
    await createStoryComment({ ...base, body: "hi" });
    await updateStoryComment({ ...base, commentId: "c1", body: "yo" });
    await deleteStoryComment({ ...base, commentId: "c1" });
    expect(vi.mocked(emit).mock.calls.map((c) => [c[1].type, c[1].entityId, c[1].data])).toEqual([
      ["story.comment.created", "s1", { projectId: "p1", commentId: "c1" }],
      ["story.comment.updated", "s1", { projectId: "p1", commentId: "c1" }],
      ["story.comment.deleted", "s1", { projectId: "p1", commentId: "c1" }],
    ]);
  });

  it("emits nothing when the write throws", async () => {
    db.storyComment.create.mockRejectedValue(new Error("boom"));
    await expect(createStoryComment({ ...base, body: "hi" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
