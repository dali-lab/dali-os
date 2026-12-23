import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../project-team.server", async (orig) => ({
  OffTeamError: (await orig<typeof import("../project-team.server")>()).OffTeamError,
  assertOwnerOnTeam: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { assertOwnerOnTeam, OffTeamError } from "../project-team.server";
import { updateEpic } from "../epics.server";
import { InvalidDependencyTargetError } from "../epics.server";
import {
  createStory,
  EpicArchivedError,
  ReorderMismatchError,
  reorderStories,
  StoryMoveError,
  updateStory,
} from "../stories.server";

const db = prisma as any;
const assertOwner = vi.mocked(assertOwnerOnTeam);
const request = new Request("http://x");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  assertOwner.mockResolvedValue(undefined);
  db.epic.update.mockResolvedValue({});
  db.epic.findUnique.mockResolvedValue({ projectId: "p1", archivedAt: null });
  db.userStory.findUnique.mockResolvedValue({ epicId: "e1" });
  db.userStory.findFirst.mockResolvedValue({ position: 4 });
  db.userStory.findMany = vi.fn().mockResolvedValue([]);
  db.userStory.update.mockResolvedValue({});
  db.userStory.count.mockResolvedValue(0);
  db.userStoryDependency.deleteMany.mockResolvedValue({ count: 0 });
  db.userStoryDependency.createMany.mockResolvedValue({ count: 0 });
  db.task.updateMany.mockResolvedValue({ count: 0 });
});

describe("updateEpic owner, success metric and archive", () => {
  it("writes the new fields and emits them as changed keys", async () => {
    db.epic.findUnique.mockResolvedValue({ ownerId: "u9" });
    const archivedAt = new Date("2026-12-01T00:00:00Z");
    await updateEpic({
      epicId: "e1",
      projectId: "p1",
      fields: { ownerId: "u2", successMetric: "Ten users", archivedAt },
      actorId: "u1",
      request,
    });
    expect(assertOwner).toHaveBeenCalledWith("p1", "u2", { request, currentOwnerId: "u9" });
    expect(db.epic.update).toHaveBeenCalledWith({
      where: { id: "e1" },
      data: { ownerId: "u2", successMetric: "Ten users", archivedAt, archivedById: "u1" },
    });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      type: "epic.updated",
      data: { projectId: "p1", fields: ["ownerId", "successMetric", "archivedAt"] },
    });
  });

  it("restores by clearing archivedAt", async () => {
    await updateEpic({ epicId: "e1", projectId: "p1", fields: { archivedAt: null }, actorId: "u1" });
    expect(db.epic.update).toHaveBeenCalledWith({ where: { id: "e1" }, data: { archivedAt: null, archivedById: null } });
  });

  it("rejects an owner off the project team before writing", async () => {
    assertOwner.mockRejectedValue(new OffTeamError("owner"));
    await expect(
      updateEpic({ epicId: "e1", projectId: "p1", fields: { ownerId: "stranger" }, actorId: "u1" }),
    ).rejects.toBeInstanceOf(OffTeamError);
    expect(db.epic.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("clears the owner without a team check", async () => {
    await updateEpic({ epicId: "e1", projectId: "p1", fields: { ownerId: null }, actorId: "u1" });
    expect(assertOwner).not.toHaveBeenCalled();
    expect(db.epic.update).toHaveBeenCalledWith({ where: { id: "e1" }, data: { ownerId: null } });
  });
});

describe("updateStory owner and archive", () => {
  it("rejects an owner off the project team before writing", async () => {
    assertOwner.mockRejectedValue(new OffTeamError("owner"));
    await expect(
      updateStory({ storyId: "s1", projectId: "p1", fields: { ownerId: "stranger" }, actorId: "u1" }),
    ).rejects.toBeInstanceOf(OffTeamError);
    expect(db.userStory.update).not.toHaveBeenCalled();
  });

  it("checks the new owner against the stored one", async () => {
    db.userStory.findUnique.mockResolvedValue({ epicId: "e1", ownerId: "u2" });
    await updateStory({ storyId: "s1", projectId: "p1", fields: { ownerId: "u2" }, actorId: "u1", request });
    expect(assertOwner).toHaveBeenCalledWith("p1", "u2", { request, currentOwnerId: "u2" });
  });

  it("writes an owner on the team and archivedAt, emitting both keys", async () => {
    const archivedAt = new Date();
    await updateStory({ storyId: "s1", projectId: "p1", fields: { ownerId: "u2", archivedAt }, actorId: "u1" });
    expect(db.userStory.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { ownerId: "u2", archivedAt, archivedById: "u1" } });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      type: "story.updated",
      data: { fields: ["ownerId", "archivedAt"] },
    });
  });
});

describe("updateStory move to another epic", () => {
  it("puts the story last in the target epic, moves its tasks and drops cross-epic dependencies", async () => {
    await updateStory({ storyId: "s1", projectId: "p1", fields: { epicId: "e2" }, actorId: "u1" });
    expect(db.epic.findUnique).toHaveBeenCalledWith({
      where: { id: "e2" },
      select: { projectId: true, archivedAt: true },
    });
    expect(db.userStory.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { epicId: "e2" } }));
    expect(db.userStory.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { epicId: "e2", position: 5 } });
    expect(db.task.updateMany).toHaveBeenCalledWith({ where: { storyId: "s1" }, data: { epicId: "e2" } });
    expect(db.userStoryDependency.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { storyId: "s1", dependsOnStory: { epicId: { not: "e2" } } },
          { dependsOnStoryId: "s1", story: { epicId: { not: "e2" } } },
        ],
      },
    });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { fields: ["epicId"] } });
  });

  it("drops cross-epic dependencies after replacing dependsOn in the same call", async () => {
    db.userStory.count.mockResolvedValue(1);
    await updateStory({ storyId: "s1", projectId: "p1", fields: { epicId: "e2" }, dependsOn: ["s9"], actorId: "u1" });
    const deletes = db.userStoryDependency.deleteMany.mock.invocationCallOrder;
    const create = db.userStoryDependency.createMany.mock.invocationCallOrder[0];
    expect(deletes[0]).toBeLessThan(create);
    expect(deletes[1]).toBeGreaterThan(create);
  });

  it("is a no-op when the story is already in that epic", async () => {
    expect(await updateStory({ storyId: "s1", projectId: "p1", fields: { epicId: "e1" }, actorId: "u1" })).toEqual({
      changed: false,
    });
    expect(db.task.updateMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", null],
    ["in another project", { projectId: "p2", archivedAt: null }],
    ["archived", { projectId: "p1", archivedAt: new Date() }],
  ])("rejects a target epic that is %s", async (_label, target) => {
    db.epic.findUnique.mockResolvedValue(target);
    await expect(
      updateStory({ storyId: "s1", projectId: "p1", fields: { epicId: "e2" }, actorId: "u1" }),
    ).rejects.toBeInstanceOf(StoryMoveError);
    expect(db.userStory.update).not.toHaveBeenCalled();
    expect(db.task.updateMany).not.toHaveBeenCalled();
  });
});

describe("updateStory dependencies stay inside the epic", () => {
  it("validates dependsOn targets against the story's own epic", async () => {
    db.userStory.count.mockResolvedValue(1);
    await updateStory({ storyId: "s1", projectId: "p1", fields: {}, dependsOn: ["s2"], actorId: "u1" });
    expect(db.userStory.count).toHaveBeenCalledWith({ where: { id: { in: ["s2"] }, epicId: "e1" } });
  });

  it("validates against the destination epic when the story moves in the same call", async () => {
    db.userStory.count.mockResolvedValue(1);
    await updateStory({ storyId: "s1", projectId: "p1", fields: { epicId: "e2" }, dependsOn: ["s9"], actorId: "u1" });
    expect(db.userStory.count).toHaveBeenCalledWith({ where: { id: { in: ["s9"] }, epicId: "e2" } });
  });

  it("rejects a dependency on a story in another epic without writing", async () => {
    db.userStory.count.mockResolvedValue(0);
    await expect(
      updateStory({ storyId: "s1", projectId: "p1", fields: {}, dependsOn: ["other-epic-story"], actorId: "u1" }),
    ).rejects.toBeInstanceOf(InvalidDependencyTargetError);
    expect(db.userStoryDependency.deleteMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("createStory under an archived epic", () => {
  it("refuses without writing or emitting", async () => {
    db.epic.findUnique.mockResolvedValue({ archivedAt: new Date() });
    db.userStory.create = vi.fn();
    await expect(
      createStory({ epicId: "e1", projectId: "p1", fields: { title: "New" }, actorId: "u1" }),
    ).rejects.toBeInstanceOf(EpicArchivedError);
    expect(db.userStory.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("checks the epic inside the caller's transaction", async () => {
    const tx = {
      epic: { findUnique: vi.fn().mockResolvedValue({ archivedAt: null }) },
      userStory: { create: vi.fn().mockResolvedValue({ id: "s-new" }) },
    };
    await createStory({ epicId: "e1", projectId: "p1", fields: { title: "New" }, actorId: "u1", position: 0 }, tx as never);
    expect(tx.epic.findUnique).toHaveBeenCalledWith({ where: { id: "e1" }, select: { archivedAt: true } });
    expect(tx.userStory.create).toHaveBeenCalled();
  });
});

describe("reorderStories", () => {
  it("compares against non-archived stories, writes positions and emits story.reordered", async () => {
    db.userStory.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    await reorderStories({ epicId: "e1", projectId: "p1", storyIds: ["b", "a"], actorId: "u1" });
    expect(db.userStory.findMany).toHaveBeenCalledWith({
      where: { epicId: "e1", archivedAt: null },
      select: { id: true },
    });
    expect(db.userStory.update.mock.calls.map((c: any[]) => c[0])).toEqual([
      { where: { id: "b" }, data: { position: 0 } },
      { where: { id: "a" }, data: { position: 1 } },
    ]);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "story.reordered",
      entityId: "e1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", storyIds: ["b", "a"] },
      request: undefined,
    });
  });

  it.each([
    ["a missing story", ["a"]],
    ["an extra story", ["a", "b", "c"]],
    ["a duplicate", ["a", "a"]],
  ])("rejects %s without writing", async (_label, ids) => {
    db.userStory.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    await expect(
      reorderStories({ epicId: "e1", projectId: "p1", storyIds: ids, actorId: "u1" }),
    ).rejects.toBeInstanceOf(ReorderMismatchError);
    expect(db.userStory.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
