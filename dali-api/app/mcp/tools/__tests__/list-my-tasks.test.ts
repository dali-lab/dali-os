import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { runListMyTasks, LIST_MY_TASKS_TOOL } from "~/mcp/tools/list-my-tasks";

const mockPrisma = prisma as unknown as {
  task: { findMany: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("list_my_tasks", () => {
  it("requires the mcp:read scope", () => {
    expect(LIST_MY_TASKS_TOOL.requiredScope).toBe("mcp:read");
  });

  it("defaults to open statuses and filters by caller assignment", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      {
        id: "t1",
        title: "Wire up auth",
        status: "InProgress",
        priority: "High",
        dueAt: new Date("2026-06-10T00:00:00Z"),
        createdAt: new Date("2026-06-01T00:00:00Z"),
        projectId: "p1",
        project: { name: "Alpha" },
        epicId: null,
        epic: null,
        domain: { displayName: "Dev" },
        dependencies: [],
        assignees: [{ userId: "u1" }, { userId: "u2" }],
      },
    ]);
    const out = await runListMyTasks("u1", {});
    expect(out.tasks).toHaveLength(1);
    expect(out.tasks[0]).toMatchObject({
      id: "t1",
      projectName: "Alpha",
      domainName: "Dev",
      assigneeUserIds: ["u1", "u2"],
      dueAt: "2026-06-10T00:00:00.000Z",
      epicArchived: false,
    });
    expect(mockPrisma.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          assignees: { some: { userId: "u1" } },
          status: { in: ["Todo", "InProgress", "InReview"] },
        }),
      }),
    );
  });

  it("keeps the epic name of a task whose epic is archived and flags it", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      {
        id: "t1",
        title: "Wire up auth",
        status: "Todo",
        priority: "Normal",
        dueAt: null,
        createdAt: new Date("2026-06-01T00:00:00Z"),
        projectId: "p1",
        project: { name: "Alpha" },
        epicId: "e1",
        epic: { title: "Onboarding", archivedAt: new Date("2026-12-01") },
        domain: null,
        dependencies: [],
        assignees: [],
      },
    ]);
    const out = await runListMyTasks("u1", {});
    expect(out.tasks[0]).toMatchObject({ epicId: "e1", epicTitle: "Onboarding", epicArchived: true });
  });

  it("honors explicit status + projectId filters", async () => {
    mockPrisma.task.findMany.mockResolvedValue([]);
    await runListMyTasks("u1", { status: ["Done"], projectId: "p1" });
    expect(mockPrisma.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ["Done"] },
          projectId: "p1",
        }),
      }),
    );
  });

  it("pages by offset with an id tiebreak on the nullable dueAt sort", async () => {
    const row = (id: string) => ({
      id,
      title: id,
      status: "Todo",
      priority: "Normal",
      dueAt: null,
      createdAt: new Date("2026-06-01T00:00:00Z"),
      projectId: "p1",
      project: { name: "Alpha" },
      epicId: null,
      epic: null,
      domain: null,
      dependencies: [],
      assignees: [],
    });
    mockPrisma.task.findMany.mockResolvedValueOnce([row("a"), row("b")]);
    const first = await runListMyTasks("u1", { limit: 1 });
    expect(first.tasks.map((t) => t.id)).toEqual(["a"]);
    expect(first.page).toMatchObject({ hasMore: true, limit: 1 });
    expect(mockPrisma.task.findMany.mock.calls[0][0].orderBy.at(-1)).toEqual({ id: "asc" });

    mockPrisma.task.findMany.mockResolvedValueOnce([row("b")]);
    const second = await runListMyTasks("u1", { limit: 1, cursor: first.page.nextCursor! });
    expect(mockPrisma.task.findMany.mock.calls[1][0]).toMatchObject({ skip: 1, take: 2 });
    expect(second.tasks.map((t) => t.id)).toEqual(["b"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("caps the limit at 100 and rejects a bad cursor", async () => {
    mockPrisma.task.findMany.mockResolvedValue([]);
    await runListMyTasks("u1", { limit: 5000 });
    expect(mockPrisma.task.findMany.mock.calls[0][0].take).toBe(101);
    await expect(runListMyTasks("u1", { cursor: "nope" })).rejects.toThrow(/Invalid cursor/);
  });
});
