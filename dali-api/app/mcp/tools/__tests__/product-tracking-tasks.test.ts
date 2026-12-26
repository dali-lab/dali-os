import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    project: { findUnique: vi.fn() },
    term: { findMany: vi.fn() },
    task: { findUnique: vi.fn(), findMany: vi.fn() },
    educationOffering: { findUnique: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isProjectMember: vi.fn(),
  getUserRoles: vi.fn().mockResolvedValue({}),
}));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/projects/lib/attention-settings.server", () => ({
  attentionSettings: vi.fn(async () => ({ inProgressQuietDays: 10, inReviewQuietDays: 5, carrySprints: 3 })),
}));
vi.mock("~/projects/lib/sprint-boundaries.server", () => ({ loadMeetingDates: vi.fn() }));
vi.mock("~/projects/lib/task-create.server", () => ({
  createTask: vi.fn(),
  TaskCreateError: class TaskCreateError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  },
}));
vi.mock("~/projects/lib/task-update.server", () => ({
  updateTask: vi.fn(),
  TaskUpdateError: class TaskUpdateError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  },
}));
vi.mock("~/projects/lib/task-status.server", () => ({
  moveTask: vi.fn(),
  TaskMoveError: class TaskMoveError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  },
}));
vi.mock("~/projects/lib/core-board.server", () => ({
  getCoreBoardProject: vi.fn().mockResolvedValue({ id: "core", name: "Core" }),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { createTask } from "~/projects/lib/task-create.server";
import { updateTask } from "~/projects/lib/task-update.server";
import { moveTask } from "~/projects/lib/task-status.server";
import { runCreateTask } from "~/mcp/tools/create-task";
import { runUpdateTask } from "~/mcp/tools/update-task";
import { runUpdateTaskStatus } from "~/mcp/tools/update-task-status";
import { runGetTask } from "~/mcp/tools/get-task";
import { runListMyTasks } from "~/mcp/tools/list-my-tasks";

const db = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  term: { findMany: ReturnType<typeof vi.fn> };
  task: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
  educationOffering: { findUnique: ReturnType<typeof vi.fn> };
};

const TERM = {
  id: "tm",
  code: "26W",
  startDate: new Date("2026-01-05T00:00:00Z"),
  endDate: new Date("2026-01-20T00:00:00Z"),
};

function board(over: Record<string, unknown> = {}) {
  db.project.findUnique.mockResolvedValue({
    id: "p1",
    kind: "Standard",
    sprintAnchor: "Monday",
    sprintWeekday: null,
    sprintMeetingId: null,
    projectTerms: [{ termId: "tm" }],
    ...over,
  });
  db.term.findMany.mockResolvedValue([TERM]);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-14T17:00:00Z"));
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(true);
  vi.mocked(isFeatureEnabled).mockResolvedValue(false);
  vi.mocked(createTask).mockResolvedValue({
    id: "t-new",
    status: "Todo",
    position: 0,
    dueAt: null,
    dueAtDefault: false,
    sprintStartsOn: null,
  });
  vi.mocked(updateTask).mockResolvedValue({ noop: false });
  vi.mocked(moveTask).mockResolvedValue({} as never);
  board();
});

afterEach(() => vi.useRealTimers());

const created = () => vi.mocked(createTask).mock.calls[0][0] as Record<string, any>;
const patched = () => vi.mocked(updateTask).mock.calls[0][0].patch as Record<string, any>;

describe("create_task sprints", () => {
  const filed = (sprintStartsOn: string | null, dueAt: string | null = null, dueAtDefault = false) =>
    vi.mocked(createTask).mockResolvedValue({
      id: "t-new",
      status: "Todo",
      position: 0,
      dueAt: dueAt ? new Date(dueAt) : null,
      dueAtDefault,
      sprintStartsOn: sprintStartsOn ? new Date(sprintStartsOn) : null,
    });

  it("files a task with nothing set in Backlog and leaves sprint and deadline to createTask", async () => {
    const out = await runCreateTask("u1", { projectId: "p1", title: "x" });
    expect(created()).toMatchObject({ status: "Backlog", sprintStartsOn: null, dueAt: null });
    expect(created()).not.toHaveProperty("dueAtDefault");
    expect(out).toMatchObject({ sprintStartsOn: null, dueAt: null, dueAtDefault: false });
  });

  it("does not pick a sprint or deadline for a task outside Backlog", async () => {
    filed("2026-01-12T00:00:00Z", "2026-01-18T00:00:00Z", true);
    const out = await runCreateTask("u1", { projectId: "p1", title: "x", status: "Todo" });
    expect(created()).toMatchObject({ status: "Todo", sprintStartsOn: null, dueAt: null });
    expect(out).toMatchObject({
      sprintStartsOn: "2026-01-12",
      sprintNumber: 2,
      dueAtDefault: true,
      dueAt: "2026-01-18T00:00:00.000Z",
    });
  });

  it("passes the requested sprint and defaults the status to Todo", async () => {
    await runCreateTask("u1", { projectId: "p1", title: "x", sprintStartsOn: "2026-01-05" });
    expect(created()).toMatchObject({ status: "Todo", sprintStartsOn: new Date("2026-01-05T00:00:00Z"), dueAt: null });
  });

  it("resolves sprintNumber against the board's current term", async () => {
    await runCreateTask("u1", { projectId: "p1", title: "x", sprintNumber: 1 });
    expect(created().sprintStartsOn).toEqual(new Date("2026-01-05T00:00:00Z"));
  });

  it("passes an explicit deadline through untouched", async () => {
    await runCreateTask("u1", { projectId: "p1", title: "x", dueAt: "2026-01-08T17:00:00Z" });
    expect(created().dueAt).toEqual(new Date("2026-01-08T17:00:00Z"));
    expect(created().sprintStartsOn).toBeNull();
  });

  it("sends an empty sprintStartsOn as no sprint", async () => {
    await runCreateTask("u1", { projectId: "p1", title: "x", status: "Todo", sprintStartsOn: "" });
    expect(created()).toMatchObject({ status: "Todo", sprintStartsOn: null, dueAt: null });
  });

  it("rejects a date that does not start a sprint on this board", async () => {
    await expect(runCreateTask("u1", { projectId: "p1", title: "x", sprintStartsOn: "2026-01-06" })).rejects.toMatchObject({
      status: 400,
    });
    expect(createTask).not.toHaveBeenCalled();
  });

  it("rejects a sprint number the term does not have", async () => {
    await expect(runCreateTask("u1", { projectId: "p1", title: "x", sprintNumber: 9 })).rejects.toMatchObject({ status: 400 });
  });

  it("rejects asking for a sprint on a board with none", async () => {
    board({ sprintAnchor: "None" });
    await expect(runCreateTask("u1", { projectId: "p1", title: "x", sprintStartsOn: "2026-01-12" })).rejects.toMatchObject({
      status: 400,
    });
  });

  it("passes the offering through for createTask to validate", async () => {
    await runCreateTask("u1", { projectId: "p1", title: "x", offeringId: "o1" });
    expect(created().offeringId).toBe("o1");
  });

  it("still requires edit access", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(runCreateTask("u1", { projectId: "p1", title: "x", status: "Todo" })).rejects.toMatchObject({ status: 403 });
  });
});

describe("update_task sprints", () => {
  const existing = () => db.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });

  it("passes the resolved sprint and leaves deadline handling to updateTask", async () => {
    existing();
    await runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "2026-01-12" });
    expect(patched().sprintStartsOn).toEqual(new Date("2026-01-12T00:00:00Z"));
    expect(patched()).not.toHaveProperty("dueAt");
    expect(patched()).not.toHaveProperty("dueAtDefault");
  });

  it("resolves sprintNumber", async () => {
    existing();
    await runUpdateTask("u1", { taskId: "t1", sprintNumber: 2 });
    expect(patched().sprintStartsOn).toEqual(new Date("2026-01-12T00:00:00Z"));
  });

  it("passes an explicit dueAt alongside a sprint", async () => {
    existing();
    await runUpdateTask("u1", { taskId: "t1", dueAt: "2026-01-09T12:00:00Z", sprintStartsOn: "2026-01-05" });
    expect(patched().dueAt).toEqual(new Date("2026-01-09T12:00:00Z"));
    expect(patched()).not.toHaveProperty("dueAtDefault");
  });

  it("sends an empty sprintStartsOn as no sprint", async () => {
    existing();
    await runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "" });
    expect(patched().sprintStartsOn).toBeNull();
  });

  it("rejects a date that is not a sprint start and a caller without access", async () => {
    existing();
    await expect(runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "2026-01-13" })).rejects.toMatchObject({ status: 400 });
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "2026-01-12" })).rejects.toMatchObject({ status: 403 });
  });

  it("sets and clears offeringId", async () => {
    existing();
    await runUpdateTask("u1", { taskId: "t1", offeringId: "o1" });
    expect(patched().offeringId).toBe("o1");
    vi.mocked(updateTask).mockClear();
    await runUpdateTask("u1", { taskId: "t1", offeringId: "" });
    expect(patched().offeringId).toBeNull();
  });
});

describe("update_task_status auto-assign", () => {
  const task = () =>
    db.task.findUnique.mockResolvedValue({ id: "t1", status: "Todo", projectId: "p1", assignees: [] });
  const moved = (autoAssignedUserId: string | null) =>
    vi.mocked(moveTask).mockResolvedValue({ autoAssignedUserId } as never);

  it("reports autoAssigned when moveTask assigned the caller", async () => {
    task();
    moved("u1");
    const out = await runUpdateTaskStatus("u1", { taskId: "t1", status: "InProgress" });
    expect(moveTask).toHaveBeenCalledWith({ taskId: "t1", actorId: "u1", status: "InProgress" });
    expect(out.autoAssigned).toBe(true);
  });

  it("reports not auto-assigned when moveTask did not assign anyone", async () => {
    task();
    moved(null);
    const out = await runUpdateTaskStatus("u1", { taskId: "t1", status: "InProgress" });
    expect(out.autoAssigned).toBe(false);
  });

  it("does not consult the feature flag itself", async () => {
    task();
    moved(null);
    await runUpdateTaskStatus("u1", { taskId: "t1", status: "InProgress" });
    expect(isFeatureEnabled).not.toHaveBeenCalled();
  });
});

describe("get_task", () => {
  const row = (kind: string, over: Record<string, unknown> = {}) => ({
    id: "t1",
    title: "x",
    description: null,
    status: "Todo",
    priority: "Normal",
    dueAt: null,
    startsAt: null,
    storyId: "s1",
    sprintStartsOn: new Date("2026-01-12T00:00:00Z"),
    carryCount: 2,
    completedAt: null,
    dueAtDefault: true,
    offeringId: "o1",
    archivedAt: null,
    checklist: null,
    githubRepo: null,
    githubIssueNumber: null,
    githubIssueUrl: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    project: { id: "p1", name: "P", kind },
    epic: null,
    domain: null,
    createdBy: { id: "u1", firstName: "A", lastName: "B" },
    dependencies: [],
    blocking: [],
    assignees: [],
    _count: { comments: 0 },
    comments: [],
    files: [],
    ...over,
  });

  it("returns the sprint fields", async () => {
    db.task.findUnique.mockResolvedValue(row("Standard"));
    const out = await runGetTask("u1", { taskId: "t1" });
    expect(out).toMatchObject({
      sprintStartsOn: "2026-01-12",
      sprintNumber: 2,
      carryCount: 2,
      completedAt: null,
      dueAtDefault: true,
      offeringId: "o1",
      storyId: "s1",
      project: { id: "p1", name: "P" },
    });
    expect(isCore).not.toHaveBeenCalled();
  });

  it("keeps Core board tasks from non-Core callers", async () => {
    db.task.findUnique.mockResolvedValue(row("CoreBoard"));
    await expect(runGetTask("u1", { taskId: "t1" })).rejects.toMatchObject({ status: 403 });
  });

  it("lets Core read a Core board task", async () => {
    db.task.findUnique.mockResolvedValue(row("CoreBoard"));
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(runGetTask("u1", { taskId: "t1" })).resolves.toMatchObject({ id: "t1" });
  });

  it("leaves the sprint out for an unplanned task", async () => {
    db.task.findUnique.mockResolvedValue(row("Standard", { sprintStartsOn: null }));
    const out = await runGetTask("u1", { taskId: "t1" });
    expect(out).toMatchObject({ sprintStartsOn: null, sprintNumber: null });
  });
});

describe("list_my_tasks", () => {
  it("skips archived tasks and projects and returns the sprint fields", async () => {
    db.task.findMany.mockResolvedValue([
      {
        id: "t1",
        title: "x",
        status: "Todo",
        priority: "Normal",
        dueAt: null,
        sprintStartsOn: new Date("2026-01-12T00:00:00Z"),
        carryCount: 1,
        completedAt: new Date("2026-01-13T00:00:00Z"),
        dueAtDefault: true,
        offeringId: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        projectId: "p1",
        project: { name: "P" },
        epicId: null,
        epic: null,
        domain: null,
        dependencies: [],
        assignees: [],
      },
    ]);
    const out = await runListMyTasks("u1", {});
    expect(db.task.findMany.mock.calls[0][0].where).toMatchObject({
      archivedAt: null,
      project: { status: { not: "Archived" } },
    });
    expect(out.tasks[0]).toMatchObject({
      sprintStartsOn: "2026-01-12",
      carryCount: 1,
      completedAt: "2026-01-13T00:00:00.000Z",
      dueAtDefault: true,
      offeringId: null,
    });
  });
});
