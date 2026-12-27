import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    task: { groupBy: vi.fn() },
    userStory: { findMany: vi.fn() },
    epic: { findMany: vi.fn() },
  },
}));

import { prisma } from "~/lib/db.server";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";

const db = prisma as unknown as {
  task: { groupBy: ReturnType<typeof vi.fn> };
  userStory: { findMany: ReturnType<typeof vi.fn> };
  epic: { findMany: ReturnType<typeof vi.fn> };
};

beforeEach(() => vi.clearAllMocks());

describe("loadProjectRollups", () => {
  it("scopes every read to the project and groups tasks by status", async () => {
    db.task.groupBy.mockResolvedValue([]);
    db.userStory.findMany.mockResolvedValue([]);
    db.epic.findMany.mockResolvedValue([]);
    await loadProjectRollups("p1");
    expect(db.task.groupBy).toHaveBeenCalledWith({ by: ["epicId", "storyId", "status"], where: { projectId: "p1" } });
    expect(db.userStory.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { epic: { projectId: "p1" } } }));
    expect(db.epic.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { projectId: "p1" } }));
  });

  it("computes stories from their tasks and epics from stories plus loose tasks", async () => {
    db.task.groupBy.mockResolvedValue([
      { epicId: "e1", storyId: "s1", status: "Done" },
      { epicId: "e1", storyId: "s2", status: "Todo" },
      { epicId: "e1", storyId: null, status: "Done" },
      { epicId: null, storyId: null, status: "Todo" },
    ]);
    db.userStory.findMany.mockResolvedValue([
      { id: "s1", epicId: "e1", statusOverride: null },
      { id: "s2", epicId: "e1", statusOverride: "Done" },
      { id: "s3", epicId: "e1", statusOverride: null },
    ]);
    db.epic.findMany.mockResolvedValue([
      { id: "e1", statusOverride: null },
      { id: "e2", statusOverride: "Cancelled" },
    ]);
    const { stories, epics } = await loadProjectRollups("p1");
    expect(stories.get("s1")!.effective).toBe("Done");
    expect(stories.get("s2")).toEqual({ computed: "Todo", override: "Done", effective: "Done" });
    expect(stories.get("s3")!.effective).toBe("Backlog");
    expect(epics.get("e1")!.effective).toBe("InProgress");
    expect(epics.get("e2")).toEqual({ computed: "Backlog", override: "Cancelled", effective: "Cancelled" });
  });

  it("still rolls up an archived story but leaves it out of its epic", async () => {
    db.task.groupBy.mockResolvedValue([
      { epicId: "e1", storyId: "live", status: "Done" },
      { epicId: "e1", storyId: "shelved", status: "InProgress" },
    ]);
    db.userStory.findMany.mockResolvedValue([
      { id: "live", epicId: "e1", statusOverride: null, archivedAt: null },
      { id: "shelved", epicId: "e1", statusOverride: null, archivedAt: new Date("2026-12-01") },
    ]);
    db.epic.findMany.mockResolvedValue([{ id: "e1", statusOverride: null }]);
    const { stories, epics } = await loadProjectRollups("p1");
    expect(stories.get("shelved")!.effective).toBe("InProgress");
    expect(epics.get("e1")!.effective).toBe("Done");
  });
});
