import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/projects/lib/attention-settings.server", () => ({
  attentionSettings: vi.fn(async () => ({ inProgressQuietDays: 10, inReviewQuietDays: 5, carrySprints: 3 })),
}));
vi.mock("../../_board-sprints", async (orig) => ({ ...(await orig<object>()), loadBoardGrid: vi.fn(async () => null) }));
vi.mock("~/projects/lib/board-access.server", () => ({ canReadBoardKind: vi.fn() }));
vi.mock("~/projects/lib/core-board.server", () => ({
  getCoreBoardProject: vi.fn().mockResolvedValue({ id: "core1", name: "Core" }),
}));
vi.mock("~/projects/lib/education-board.server", () => ({
  getEducationBoardProject: vi.fn().mockResolvedValue({ id: "edu1", name: "Education" }),
}));

import { prisma } from "~/lib/db.server";
import { canReadBoardKind } from "~/projects/lib/board-access.server";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";
import { getEducationBoardProject } from "~/projects/lib/education-board.server";
import { LIST_BOARD_TASKS_TOOL, runListBoardTasks } from "../list-board-tasks";

const findMany = (prisma as unknown as { task: { findMany: ReturnType<typeof vi.fn> } }).task.findMany;

const row = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  title: "Prep slides",
  status: "Todo",
  priority: "Normal",
  dueAt: new Date("2026-10-14T00:00:00Z"),
  dueAtDefault: true,
  completedAt: null,
  offeringId: "o1",
  createdAt: new Date("2026-10-01T12:00:00Z"),
  dependencies: [],
  assignees: [{ userId: "u2" }],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(canReadBoardKind).mockResolvedValue(true);
  findMany.mockResolvedValue([row()]);
});

describe("list_board_tasks", () => {
  it("is a read tool that requires a board", () => {
    expect(LIST_BOARD_TASKS_TOOL.requiredScope).toBe("mcp:read");
    expect(LIST_BOARD_TASKS_TOOL.inputSchema.required).toEqual(["board"]);
  });

  it("rejects a caller who cannot read the Education board before touching the data", async () => {
    vi.mocked(canReadBoardKind).mockResolvedValue(false);
    await expect(runListBoardTasks("u1", { board: "education" })).rejects.toMatchObject({ status: 403 });
    expect(canReadBoardKind).toHaveBeenCalledWith("u1", "EducationBoard");
    expect(getEducationBoardProject).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it("rejects a non-Core caller on the Core board", async () => {
    vi.mocked(canReadBoardKind).mockResolvedValue(false);
    await expect(runListBoardTasks("u1", { board: "core" })).rejects.toMatchObject({ status: 403 });
    expect(canReadBoardKind).toHaveBeenCalledWith("u1", "CoreBoard");
    expect(findMany).not.toHaveBeenCalled();
  });

  it("rejects an unknown board and a malformed dueBefore", async () => {
    await expect(runListBoardTasks("u1", { board: "nope" as never })).rejects.toMatchObject({ status: 400 });
    await expect(runListBoardTasks("u1", { board: "core", dueBefore: "tomorrow" })).rejects.toMatchObject({ status: 400 });
    await expect(runListBoardTasks("u1", { board: "core", dueBefore: "2026-13-45" })).rejects.toMatchObject({ status: 400 });
  });

  it("defaults to open tasks on the chosen board and hides archived ones", async () => {
    const out = await runListBoardTasks("u1", { board: "education" });
    const where = findMany.mock.calls[0]![0].where;
    expect(where).toEqual({
      projectId: "edu1",
      archivedAt: null,
      status: { in: ["Backlog", "Todo", "InProgress", "InReview"] },
    });
    expect(out.tasks).toEqual([
      {
        id: "t1",
        title: "Prep slides",
        status: "Todo",
        priority: "Normal",
        dueAt: "2026-10-14",
        dueAtDefault: true,
        completedAt: null,
        offeringId: "o1",
        createdAt: "2026-10-01T12:00:00.000Z",
        assigneeUserIds: ["u2"],
        blocked: false,
        attention: [],
      },
    ]);
    await runListBoardTasks("u1", { board: "core" });
    expect(getCoreBoardProject).toHaveBeenCalled();
    expect(findMany.mock.calls[1]![0].where.projectId).toBe("core1");
  });

  it("applies the status, owner, offering and dueBefore filters", async () => {
    await runListBoardTasks("u1", {
      board: "education",
      status: ["Done"],
      ownerUserId: "u2",
      offeringId: "o1",
      dueBefore: "2026-10-31",
    });
    expect(findMany.mock.calls[0]![0].where).toEqual({
      projectId: "edu1",
      archivedAt: null,
      status: { in: ["Done"] },
      assignees: { some: { userId: "u2" } },
      offeringId: "o1",
      dueAt: { lte: new Date("2026-10-31T23:59:59.999Z") },
    });
  });

  it("pages with a cursor", async () => {
    findMany.mockResolvedValue([row({ id: "a" }), row({ id: "b" }), row({ id: "c" })]);
    const out = await runListBoardTasks("u1", { board: "core", limit: 2 });
    expect(out.tasks.map((t) => t.id)).toEqual(["a", "b"]);
    expect(out.page.hasMore).toBe(true);
    expect(out.page.nextCursor).toBeTruthy();
  });
});
