import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import {
  matchProjectBoardUri,
  readProjectBoardResource,
  ProjectBoardNotFoundError,
  PROJECT_BOARD_RESOURCE,
} from "~/mcp/resources/project-board";

const mockPrisma = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  term: { findMany: ReturnType<typeof vi.fn> };
  task: {
    findMany: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };
};

beforeEach(() => vi.clearAllMocks());

describe("project-board resource", () => {
  it("template + scope are right", () => {
    expect(PROJECT_BOARD_RESOURCE.uriTemplate).toBe("dali://projects/{projectId}/board");
    expect(PROJECT_BOARD_RESOURCE.requiredScope).toBe("mcp:read");
  });

  it("parses concrete URIs", () => {
    expect(matchProjectBoardUri("dali://projects/p1/board")).toEqual({ projectId: "p1" });
    expect(matchProjectBoardUri("dali://projects/p1/backlog")).toBeNull();
    expect(matchProjectBoardUri("dali://me")).toBeNull();
  });

  it("404s when the project is missing", async () => {
    mockPrisma.project.findUnique.mockResolvedValue(null);
    await expect(readProjectBoardResource("nope")).rejects.toBeInstanceOf(
      ProjectBoardNotFoundError,
    );
  });

  const task = (over: Record<string, unknown>) => ({
    id: "t",
    title: "T",
    status: "Todo",
    priority: "Normal",
    startsAt: null,
    dueAt: null,
    dueAtDefault: false,
    sprintStartsOn: null,
    carryCount: 0,
    completedAt: null,
    epicId: null,
    position: 0,
    assignees: [],
    ...over,
  });

  function board(over: Record<string, unknown> = {}) {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: "p1",
      name: "Alpha",
      status: "Active",
      kind: "Standard",
      sprintAnchor: "Monday",
      sprintWeekday: null,
      sprintMeetingId: null,
      projectTerms: [{ termId: "tm1" }],
      ...over,
    });
    mockPrisma.term.findMany.mockResolvedValue([
      {
        id: "tm1",
        code: "26X",
        startDate: new Date("2026-06-01T00:00:00Z"),
        endDate: new Date("2026-08-01T00:00:00Z"),
      },
    ]);
  }

  it("groups tasks by their stored sprint, falls back to dates for legacy rows, and the rest is backlog", async () => {
    board();
    mockPrisma.task.findMany.mockResolvedValue([
      task({ id: "stored", sprintStartsOn: new Date("2026-06-08T00:00:00Z"), dueAt: new Date("2026-06-03T00:00:00Z"), carryCount: 2, dueAtDefault: true }),
      task({ id: "legacy", dueAt: new Date("2026-06-03T00:00:00Z") }),
      task({ id: "undated" }),
      task({ id: "parked", status: "Backlog", dueAt: new Date("2026-06-03T00:00:00Z") }),
      task({ id: "done-undated", status: "Done", completedAt: new Date("2026-06-02T10:00:00Z") }),
    ]);
    const data = JSON.parse(await readProjectBoardResource("p1"));
    expect(data.anchor).toBe("Monday");
    expect(data.sprints[0]).toMatchObject({ label: "Sprint 1", startsOn: "2026-06-01", endsOn: "2026-06-07", dueDefault: "2026-06-07" });
    expect(data.sprints[0].tasks.Todo.map((c: { id: string }) => c.id)).toEqual(["legacy"]);
    expect(data.sprints[1].startsOn).toBe("2026-06-08");
    expect(data.sprints[1].tasks.Todo[0]).toMatchObject({
      id: "stored",
      sprintStartsOn: "2026-06-08",
      carryCount: 2,
      dueAtDefault: true,
    });
    expect(data.backlog.tasks.Todo.map((c: { id: string }) => c.id)).toEqual(["undated"]);
    expect(data.backlog.tasks.Backlog.map((c: { id: string }) => c.id)).toEqual(["parked"]);
    expect(data.backlog.tasks.Done[0].completedAt).toBe("2026-06-02T10:00:00.000Z");
    expect(data.backlog.openCount).toBe(2);
  });

  it("flags exactly one sprint as current", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-10T16:00:00Z"));
    try {
      board();
      mockPrisma.task.findMany.mockResolvedValue([]);
      const data = JSON.parse(await readProjectBoardResource("p1"));
      expect(data.sprints.filter((s: { current: boolean }) => s.current).map((s: { number: number }) => s.number)).toEqual([2]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("puts every task in the backlog list when the board has no sprints", async () => {
    board({ sprintAnchor: "None" });
    mockPrisma.task.findMany.mockResolvedValue([
      task({ id: "a", sprintStartsOn: new Date("2026-06-08T00:00:00Z") }),
      task({ id: "b", dueAt: new Date("2026-06-03T00:00:00Z") }),
    ]);
    const data = JSON.parse(await readProjectBoardResource("p1"));
    expect(data.sprints).toEqual([]);
    expect(data.backlog.tasks.Todo.map((c: { id: string }) => c.id)).toEqual(["a", "b"]);
  });

  it("keeps the Core board from callers who are not Core", async () => {
    board({ kind: "CoreBoard", projectTerms: [] });
    mockPrisma.term.findMany.mockResolvedValue([]);
    mockPrisma.task.findMany.mockResolvedValue([]);
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(readProjectBoardResource("p1", "u1")).rejects.toMatchObject({ status: 403 });
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(readProjectBoardResource("p1", "u1")).resolves.toContain("Alpha");
  });

  it("leaves archived tasks off the board", async () => {
    board({ projectTerms: [] });
    mockPrisma.task.findMany.mockResolvedValue([]);
    await readProjectBoardResource("p1");
    expect(mockPrisma.task.findMany.mock.calls[0][0].where).toEqual({
      projectId: "p1",
      archivedAt: null,
    });
  });

  it("names list_archived_tasks and its edit-access gate in the description", () => {
    expect(PROJECT_BOARD_RESOURCE.description).toContain(
      "list_archived_tasks (needs edit access to the project)",
    );
  });
});
