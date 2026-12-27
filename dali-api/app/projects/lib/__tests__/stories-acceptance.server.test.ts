import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma, Prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { createStory, updateStory } from "../stories.server";

const db = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.userStory.findFirst.mockResolvedValue(null);
  db.userStory.findUnique.mockResolvedValue({ checklist: [{ text: "Ships", done: true }] });
  db.userStory.create.mockResolvedValue({ id: "s1" });
  db.userStory.update.mockResolvedValue({});
});

describe("createStory acceptance criteria", () => {
  it("writes the criteria as unchecked checklist items instead of the column", async () => {
    await createStory({
      epicId: "e1",
      projectId: "p1",
      fields: { title: "S", acceptanceCriteria: "- Loads\n- Saves" },
      actorId: "u1",
    });
    const data = db.userStory.create.mock.calls[0][0].data;
    expect(data.checklist).toEqual([
      { text: "Loads", done: false },
      { text: "Saves", done: false },
    ]);
    expect(data).not.toHaveProperty("acceptanceCriteria");
  });

  it("appends to a passed checklist without repeating its items", async () => {
    await createStory({
      epicId: "e1",
      projectId: "p1",
      fields: { title: "S", acceptanceCriteria: "loads\nSaves" },
      checklist: [{ text: "Loads", done: true }],
      position: 0,
      actorId: "u1",
    });
    expect(db.userStory.create.mock.calls[0][0].data.checklist).toEqual([
      { text: "Loads", done: true },
      { text: "Saves", done: false },
    ]);
  });

  it("leaves the checklist unset when there is nothing to add", async () => {
    await createStory({ epicId: "e1", projectId: "p1", fields: { title: "S", acceptanceCriteria: null }, actorId: "u1" });
    await createStory({ epicId: "e1", projectId: "p1", fields: { title: "S", acceptanceCriteria: "  \n" }, actorId: "u1" });
    for (const call of db.userStory.create.mock.calls) {
      expect(call[0].data).not.toHaveProperty("checklist");
      expect(call[0].data).not.toHaveProperty("acceptanceCriteria");
    }
  });
});

describe("updateStory acceptance criteria", () => {
  it("appends to the stored checklist in the same write and reports checklist as changed", async () => {
    await updateStory({
      storyId: "s1",
      projectId: "p1",
      fields: { title: "T", acceptanceCriteria: "ships\nTested" },
      actorId: "u1",
    });
    expect(db.userStory.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: "s1" },
      data: {
        title: "T",
        checklist: [
          { text: "Ships", done: true },
          { text: "Tested", done: false },
        ],
      },
    });
    expect(vi.mocked(emit).mock.calls[0][1].data).toEqual({ projectId: "p1", fields: ["title", "checklist"] });
  });

  it("appends to a checklist sent in the same call instead of the stored one", async () => {
    await updateStory({
      storyId: "s1",
      projectId: "p1",
      fields: { acceptanceCriteria: "Tested" },
      checklist: [{ text: "Fresh", done: false }],
      actorId: "u1",
    });
    expect(db.userStory.update.mock.calls[0][0].data.checklist).toEqual([
      { text: "Fresh", done: false },
      { text: "Tested", done: false },
    ]);
  });

  it("starts a checklist for a story that has none", async () => {
    db.userStory.findUnique.mockResolvedValue({ checklist: null });
    await updateStory({ storyId: "s1", projectId: "p1", fields: { acceptanceCriteria: "A" }, actorId: "u1" });
    expect(db.userStory.update.mock.calls[0][0].data.checklist).toEqual([{ text: "A", done: false }]);
  });

  it("does nothing for empty criteria alone, and never clears the checklist", async () => {
    expect(await updateStory({ storyId: "s1", projectId: "p1", fields: { acceptanceCriteria: null }, actorId: "u1" })).toEqual({
      changed: false,
    });
    expect(await updateStory({ storyId: "s1", projectId: "p1", fields: { acceptanceCriteria: "" }, actorId: "u1" })).toEqual({
      changed: false,
    });
    expect(db.userStory.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("does nothing when every criterion is already on the checklist", async () => {
    expect(
      await updateStory({ storyId: "s1", projectId: "p1", fields: { acceptanceCriteria: "- ships\n[x] SHIPS" }, actorId: "u1" }),
    ).toEqual({ changed: false });
    expect(db.userStory.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("writes only the other fields when every criterion is a duplicate", async () => {
    await updateStory({ storyId: "s1", projectId: "p1", fields: { title: "T", acceptanceCriteria: "Ships" }, actorId: "u1" });
    expect(db.userStory.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { title: "T" } });
    expect(vi.mocked(emit).mock.calls[0][1].data).toEqual({ projectId: "p1", fields: ["title"] });
  });

  it("ignores empty criteria next to other fields", async () => {
    await updateStory({ storyId: "s1", projectId: "p1", fields: { title: "T", acceptanceCriteria: null }, actorId: "u1" });
    expect(db.userStory.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { title: "T" } });
    expect(vi.mocked(emit).mock.calls[0][1].data).toEqual({ projectId: "p1", fields: ["title"] });
  });

  it("keeps an explicit empty checklist clearing to null", async () => {
    await updateStory({ storyId: "s1", projectId: "p1", fields: {}, checklist: [], actorId: "u1" });
    expect(db.userStory.update.mock.calls[0][0].data.checklist).toBe(Prisma.JsonNull);
  });
});
