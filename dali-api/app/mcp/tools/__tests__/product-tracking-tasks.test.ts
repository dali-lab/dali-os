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
  task: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
  educationOffering: { findUnique: ReturnType<typeof vi.fn> };
};

function board(over: Record<string, unknown> = {}) {
  db.project.findUnique.mockResolvedValue({
    id: "p1",
    kind: "Standard",
    sprintAnchor: "Monday",
    sprintWeekday: null,
    sprintMeetingId: null,
    projectTerms: [
      {
        term: {
          id: "tm",
          code: "26W",
          sortKey: 1,
          startDate: new Date("2026-01-05T00:00:00Z"),
          endDate: new Date("2026-01-20T00:00:00Z"),
        },
      },
    ],
    ...over,
  });
}

const SPRINT_1_DUE = "2026-01-12T04:59:59.000Z";
const SPRINT_2_DUE = "2026-01-21T04:59:59.000Z";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-14T17:00:00Z"));
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(true);
  vi.mocked(isFeatureEnabled).mockResolvedValue(false);
  vi.mocked(createTask).mockResolvedValue({ id: "t-new", status: "Todo", position: 0 });
  vi.mocked(updateTask).mockResolvedValue({ noop: false });
  vi.mocked(moveTask).mockResolvedValue({} as never);
  board();
});

afterEach(() => vi.useRealTimers());

const created = () => vi.mocked(createTask).mock.calls[0][0] as Record<string, any>;
const patched = () => vi.mocked(updateTask).mock.calls[0][0].patch as Record<string, any>;

describe("create_task sprints and default deadline", () => {
  it("files a task with nothing set in Backlog with no sprint or deadline", async () => {
    const out = await runCreateTask("u1", { projectId: "p1", title: "x" });
    expect(created()).toMatchObject({ status: "Backlog", sprintStartsOn: null, dueAtDefault: false, dueAt: null });
    expect(out).toMatchObject({ sprintStartsOn: null, dueAt: null, dueAtDefault: false });
  });

  it("puts a task outside Backlog in the current sprint with its default deadline", async () => {
    const out = await runCreateTask("u1", { projectId: "p1", title: "x", status: "Todo" });
    expect(created().sprintStartsOn).toEqual(new Date("2026-01-12T00:00:00Z"));
    expect(created().dueAt.toISOString()).toBe(SPRINT_2_DUE);
    expect(created().dueAtDefault).toBe(true);
    expect(out).toMatchObject({ sprintStartsOn: "2026-01-12", sprintNumber: 2, dueAtDefault: true, dueAt: SPRINT_2_DUE });
  });

  it("plans into the requested sprint, defaulting the status to Todo and the deadline to that sprint's last day", async () => {
    await runCreateTask("u1", { projectId: "p1", title: "x", sprintStartsOn: "2026-01-05" });
    expect(created()).toMatchObject({ status: "Todo", sprintStartsOn: new Date("2026-01-05T00:00:00Z"), dueAtDefault: true });
    expect(created().dueAt.toISOString()).toBe(SPRINT_1_DUE);
  });

  it("resolves sprintNumber against the board's current term", async () => {
    await runCreateTask("u1", { projectId: "p1", title: "x", sprintNumber: 1 });
    expect(created().sprintStartsOn).toEqual(new Date("2026-01-05T00:00:00Z"));
  });

  it("keeps an explicit deadline and derives the sprint from it", async () => {
    await runCreateTask("u1", { projectId: "p1", title: "x", dueAt: "2026-01-08T17:00:00Z" });
    expect(created().sprintStartsOn).toEqual(new Date("2026-01-05T00:00:00Z"));
    expect(created().dueAt).toEqual(new Date("2026-01-08T17:00:00Z"));
    expect(created().dueAtDefault).toBe(false);
  });

  it("leaves a task with an empty sprintStartsOn unplanned and without a default deadline", async () => {
    await runCreateTask("u1", { projectId: "p1", title: "x", status: "Todo", sprintStartsOn: "" });
    expect(created()).toMatchObject({ status: "Todo", sprintStartsOn: null, dueAt: null, dueAtDefault: false });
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

  it("gives a board with no sprints no sprint and no default deadline, and rejects asking for one", async () => {
    board({ sprintAnchor: "None" });
    await runCreateTask("u1", { projectId: "p1", title: "x", status: "Todo" });
    expect(created()).toMatchObject({ sprintStartsOn: null, dueAt: null, dueAtDefault: false });
    await expect(runCreateTask("u1", { projectId: "p1", title: "x", sprintStartsOn: "2026-01-12" })).rejects.toMatchObject({
      status: 400,
    });
  });

  it("checks the offering exists and passes it through", async () => {
    db.educationOffering.findUnique.mockResolvedValueOnce(null);
    await expect(runCreateTask("u1", { projectId: "p1", title: "x", offeringId: "o9" })).rejects.toMatchObject({ status: 400 });
    db.educationOffering.findUnique.mockResolvedValueOnce({ id: "o1" });
    await runCreateTask("u1", { projectId: "p1", title: "x", offeringId: "o1" });
    expect(created().offeringId).toBe("o1");
  });

  it("still requires edit access", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(runCreateTask("u1", { projectId: "p1", title: "x", status: "Todo" })).rejects.toMatchObject({ status: 403 });
  });
});

describe("update_task sprints", () => {
  const existing = (over: Record<string, unknown> = {}) =>
    db.task.findUnique.mockResolvedValue({
      id: "t1",
      projectId: "p1",
      status: "Todo",
      dueAt: new Date("2026-01-12T04:59:59Z"),
      dueAtDefault: true,
      ...over,
    });

  it("moves a default deadline with the task to the new sprint", async () => {
    existing();
    await runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "2026-01-12" });
    expect(patched().sprintStartsOn).toEqual(new Date("2026-01-12T00:00:00Z"));
    expect(patched().dueAt.toISOString()).toBe(SPRINT_2_DUE);
    expect(patched().dueAtDefault).toBe(true);
  });

  it("leaves a deadline the member set alone", async () => {
    existing({ dueAtDefault: false });
    await runUpdateTask("u1", { taskId: "t1", sprintNumber: 2 });
    expect(patched().sprintStartsOn).toEqual(new Date("2026-01-12T00:00:00Z"));
    expect(patched()).not.toHaveProperty("dueAt");
    expect(patched()).not.toHaveProperty("dueAtDefault");
  });

  it("marks an explicit dueAt as not a default", async () => {
    existing();
    await runUpdateTask("u1", { taskId: "t1", dueAt: "2026-01-09T12:00:00Z", sprintStartsOn: "2026-01-05" });
    expect(patched().dueAt).toEqual(new Date("2026-01-09T12:00:00Z"));
    expect(patched().dueAtDefault).toBe(false);
  });

  it("sends the task to Backlog and drops a default deadline", async () => {
    existing();
    await runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "" });
    expect(patched()).toMatchObject({ sprintStartsOn: null, dueAt: null, dueAtDefault: false });
  });

  it("keeps a member's own deadline when the task goes to Backlog", async () => {
    existing({ dueAtDefault: false });
    await runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "" });
    expect(patched().sprintStartsOn).toBeNull();
    expect(patched()).not.toHaveProperty("dueAt");
  });

  it("fills a default deadline for an open task that has none", async () => {
    existing({ dueAt: null, dueAtDefault: false });
    await runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "2026-01-05" });
    expect(patched().dueAt.toISOString()).toBe(SPRINT_1_DUE);
    expect(patched().dueAtDefault).toBe(true);
  });

  it("does not fill a deadline for a Backlog-status task", async () => {
    existing({ dueAt: null, dueAtDefault: false, status: "Backlog" });
    await runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "2026-01-05" });
    expect(patched()).not.toHaveProperty("dueAt");
  });

  it("rejects a date that is not a sprint start and a caller without access", async () => {
    existing();
    await expect(runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "2026-01-13" })).rejects.toMatchObject({ status: 400 });
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(runUpdateTask("u1", { taskId: "t1", sprintStartsOn: "2026-01-12" })).rejects.toMatchObject({ status: 403 });
  });

  it("sets, clears and validates offeringId", async () => {
    existing();
    db.educationOffering.findUnique.mockResolvedValueOnce({ id: "o1" });
    await runUpdateTask("u1", { taskId: "t1", offeringId: "o1" });
    expect(patched().offeringId).toBe("o1");
    vi.mocked(updateTask).mockClear();
    await runUpdateTask("u1", { taskId: "t1", offeringId: "" });
    expect(patched().offeringId).toBeNull();
    db.educationOffering.findUnique.mockResolvedValueOnce(null);
    await expect(runUpdateTask("u1", { taskId: "t1", offeringId: "nope" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("update_task_status auto-assign", () => {
  const task = (over: Record<string, unknown> = {}) =>
    db.task.findUnique.mockResolvedValue({ id: "t1", status: "Todo", projectId: "p1", assignees: [], ...over });

  it("asks moveTask to assign the caller when an unassigned task goes to InProgress with the flag on", async () => {
    task();
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    vi.mocked(moveTask).mockResolvedValue({ autoAssigned: true } as never);
    const out = await runUpdateTaskStatus("u1", { taskId: "t1", status: "InProgress" });
    expect(moveTask).toHaveBeenCalledWith(expect.objectContaining({ status: "InProgress", autoAssign: true }));
    expect(isFeatureEnabled).toHaveBeenCalledWith("product-tracking", "u1", expect.anything());
    expect(out.autoAssigned).toBe(true);
  });

  it("does nothing extra with the flag off", async () => {
    task();
    const out = await runUpdateTaskStatus("u1", { taskId: "t1", status: "InProgress" });
    expect(vi.mocked(moveTask).mock.calls[0][0]).not.toHaveProperty("autoAssign");
    expect(out.autoAssigned).toBe(false);
  });

  it.each(["Todo", "InReview", "Done", "Backlog"])("never auto-assigns a move to %s", async (status) => {
    task();
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    await runUpdateTaskStatus("u1", { taskId: "t1", status });
    expect(vi.mocked(moveTask).mock.calls[0][0]).not.toHaveProperty("autoAssign");
    expect(isFeatureEnabled).not.toHaveBeenCalled();
  });

  it("does not auto-assign a task that already has an assignee", async () => {
    task({ assignees: [{ userId: "u2" }] });
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    await runUpdateTaskStatus("u1", { taskId: "t1", status: "InProgress" });
    expect(vi.mocked(moveTask).mock.calls[0][0]).not.toHaveProperty("autoAssign");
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

  it("skips the sprint lookup for an unplanned task", async () => {
    db.task.findUnique.mockResolvedValue(row("Standard", { sprintStartsOn: null }));
    const out = await runGetTask("u1", { taskId: "t1" });
    expect(out).toMatchObject({ sprintStartsOn: null, sprintNumber: null });
    expect(db.project.findUnique).not.toHaveBeenCalled();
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
