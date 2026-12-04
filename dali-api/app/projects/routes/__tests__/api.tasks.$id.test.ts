import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/projects/lib/task-sprint.server", () => ({
  loadBoardSprintContext: vi.fn().mockResolvedValue({ kind: "Standard" }),
  sprintAt: vi.fn(),
}));
vi.mock("~/projects/lib/github-task-sync", () => ({ syncIssueForTask: vi.fn() }));
vi.mock("~/projects/lib/task-notifications.server", () => ({
  notifyTaskAssigned: vi.fn().mockResolvedValue(undefined),
}));

import { requireProjectEditAccess } from "~/lib/auth";
import { logAuditEvent } from "~/lib/audit";
import { emit } from "~/lib/events/emit.server";
import { prisma, Prisma } from "~/lib/db.server";
import { loadBoardSprintContext, sprintAt } from "~/projects/lib/task-sprint.server";
import { action, loader } from "~/projects/routes/api.tasks.$id";

const TASK_ID = "task-1";
const PROJECT_ID = "proj-1";

const mockPrisma = prisma as unknown as {
  task: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };
  taskDependency: {
    deleteMany: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
  };
  epic: { findUnique: ReturnType<typeof vi.fn> };
  userStory: { findUnique: ReturnType<typeof vi.fn> };
  taskAssignee: {
    findMany: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
  };
  taskComment: { deleteMany: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

function get() {
  const request = new Request(`http://localhost/api/tasks/${TASK_ID}`, { method: "GET" });
  return loader({ request, params: { id: TASK_ID } } as any) as Promise<Response>;
}

function call(method: "PATCH" | "DELETE", body?: unknown) {
  const request = new Request(`http://localhost/api/tasks/${TASK_ID}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return action({ request, params: { id: TASK_ID } } as any);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({
    ok: true,
    auth: { user: { sub: "user-1" } },
  } as any);
  mockPrisma.task = {
    findUnique: vi.fn().mockResolvedValue({
      id: TASK_ID,
      title: "Ship it",
      githubIssueNumber: null,
      projectId: PROJECT_ID,
    }),
    update: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
    count: vi.fn(),
  };
  mockPrisma.taskDependency = {
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    createMany: vi.fn().mockResolvedValue({ count: 0 }),
  };
  mockPrisma.epic = { findUnique: vi.fn() };
  mockPrisma.userStory = { findUnique: vi.fn() };
  mockPrisma.taskAssignee = {
    findMany: vi.fn().mockResolvedValue([]),
    createMany: vi.fn().mockResolvedValue({ count: 0 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
  };
  mockPrisma.taskComment = { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) };
  // Array form (DELETE) resolves the batch; callback form (PATCH) runs the
  // callback against the same mock client.
  mockPrisma.$transaction = vi.fn(async (arg: unknown) =>
    typeof arg === "function"
      ? (arg as (tx: unknown) => unknown)(mockPrisma)
      : Promise.all(arg as Promise<unknown>[]),
  );
});

describe("PATCH /api/tasks/:id epic", () => {
  it("rejects an epic that belongs to another project", async () => {
    mockPrisma.epic.findUnique.mockResolvedValue({ projectId: "other-project" });
    const res = await call("PATCH", { epicId: "epic-9" });
    expect(res.status).toBe(400);
    expect(mockPrisma.task.update).not.toHaveBeenCalled();
  });

  it("writes an epic from the task's own project", async () => {
    mockPrisma.epic.findUnique.mockResolvedValue({ projectId: PROJECT_ID });
    const res = await call("PATCH", { epicId: "epic-1" });
    expect(res.status).toBe(200);
    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: TASK_ID },
      data: { epicId: "epic-1", activityAt: expect.any(Date) },
    });
  });
});

describe("PATCH /api/tasks/:id dueAtDefault", () => {
  it("writes dueAtDefault true when the date is flagged as the sprint default", async () => {
    const res = await call("PATCH", { dueAt: "2026-11-06T00:00:00.000Z", dueAtDefault: true });
    expect(res.status).toBe(200);
    expect(mockPrisma.task.update.mock.calls[0]![0].data).toMatchObject({ dueAtDefault: true });
  });

  it("writes dueAtDefault false for a dueAt sent without the flag", async () => {
    await call("PATCH", { dueAt: "2026-11-06T00:00:00.000Z" });
    expect(mockPrisma.task.update.mock.calls[0]![0].data).toMatchObject({ dueAtDefault: false });
  });

  it("rejects a non-boolean dueAtDefault", async () => {
    const res = await call("PATCH", { dueAt: "2026-11-06T00:00:00.000Z", dueAtDefault: "yes" });
    expect(res.status).toBe(400);
    expect(mockPrisma.task.update).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/tasks/:id story", () => {
  it("rejects a story that belongs to another project", async () => {
    mockPrisma.userStory.findUnique.mockResolvedValue({
      epicId: "epic-x",
      epic: { projectId: "other-project" },
    });
    const res = await call("PATCH", { storyId: "story-9" });
    expect(res.status).toBe(400);
    expect(mockPrisma.task.update).not.toHaveBeenCalled();
  });

  it("links a story and pins the epic to the story's epic", async () => {
    mockPrisma.userStory.findUnique.mockResolvedValue({
      epicId: "epic-A",
      epic: { projectId: PROJECT_ID },
    });
    const res = await call("PATCH", { storyId: "story-1" });
    expect(res.status).toBe(200);
    // A story implies its epic — both are written, even though only storyId
    // was sent, so the two can never disagree.
    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: TASK_ID },
      data: { storyId: "story-1", epicId: "epic-A", activityAt: expect.any(Date) },
    });
  });

  it("drops an orphaned story when the epic moves out from under it", async () => {
    mockPrisma.task.findUnique.mockResolvedValue({
      id: TASK_ID,
      githubIssueNumber: null,
      projectId: PROJECT_ID,
      epicId: "epic-A",
      storyId: "story-1",
    });
    // The task's current story still lives under epic-A.
    mockPrisma.userStory.findUnique.mockResolvedValue({
      epicId: "epic-A",
      epic: { projectId: PROJECT_ID },
    });
    mockPrisma.epic.findUnique.mockResolvedValue({ projectId: PROJECT_ID });
    const res = await call("PATCH", { epicId: "epic-B" });
    expect(res.status).toBe(200);
    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: TASK_ID },
      data: { epicId: "epic-B", storyId: null, activityAt: expect.any(Date) },
    });
  });

  it("unlinks the story on null without touching the epic", async () => {
    mockPrisma.task.findUnique.mockResolvedValue({
      id: TASK_ID,
      githubIssueNumber: null,
      projectId: PROJECT_ID,
      epicId: "epic-A",
      storyId: "story-1",
    });
    const res = await call("PATCH", { storyId: null });
    expect(res.status).toBe(200);
    expect(mockPrisma.userStory.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: TASK_ID },
      data: { storyId: null, activityAt: expect.any(Date) },
    });
  });
});

describe("PATCH /api/tasks/:id checklist", () => {
  it("rejects a malformed item", async () => {
    const res = await call("PATCH", { checklist: [{ text: 5 }] });
    expect(res.status).toBe(400);
    expect(mockPrisma.task.update).not.toHaveBeenCalled();
  });

  it("rejects over-long item text", async () => {
    const res = await call("PATCH", { checklist: [{ text: "x".repeat(501) }] });
    expect(res.status).toBe(400);
  });

  it("rejects more than 100 items", async () => {
    const items = Array.from({ length: 101 }, (_, i) => ({ text: `item ${i}` }));
    const res = await call("PATCH", { checklist: items });
    expect(res.status).toBe(400);
  });

  it("normalizes items: trims, coerces done, drops empties", async () => {
    const res = await call("PATCH", {
      checklist: [
        { text: "  write tests  ", done: true },
        { text: "   " },
        { text: "ship it" },
      ],
    });
    expect(res.status).toBe(200);
    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: TASK_ID },
      data: {
        checklist: [
          { text: "write tests", done: true },
          { text: "ship it", done: false },
        ],
        activityAt: expect.any(Date),
      },
    });
  });

  it("clears the column with the JsonNull sentinel on null", async () => {
    const res = await call("PATCH", { checklist: null });
    expect(res.status).toBe(200);
    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: TASK_ID },
      data: { checklist: Prisma.JsonNull, activityAt: expect.any(Date) },
    });
  });

  it("clears the column when every item normalizes away", async () => {
    const res = await call("PATCH", { checklist: [{ text: "   " }] });
    expect(res.status).toBe(200);
    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: TASK_ID },
      data: { checklist: Prisma.JsonNull, activityAt: expect.any(Date) },
    });
  });
});

describe("DELETE /api/tasks/:id", () => {
  it("removes assignees and comments before the task, in one transaction", async () => {
    const res = await call("DELETE");
    expect(res.status).toBe(200);
    expect(mockPrisma.taskAssignee.deleteMany).toHaveBeenCalledWith({
      where: { taskId: TASK_ID },
    });
    expect(mockPrisma.taskComment.deleteMany).toHaveBeenCalledWith({
      where: { taskId: TASK_ID },
    });
    expect(mockPrisma.task.delete).toHaveBeenCalledWith({ where: { id: TASK_ID } });
    expect(mockPrisma.$transaction).toHaveBeenCalledOnce();
  });

  it("emits task.deleted, which carries the audit row with the title and project", async () => {
    await call("DELETE");
    expect(emit).toHaveBeenCalledWith(
      mockPrisma,
      expect.objectContaining({
        type: "task.deleted",
        entityId: TASK_ID,
        actor: { kind: "member", userId: "user-1" },
        data: { projectId: PROJECT_ID },
        auditMetadata: { title: "Ship it" },
      }),
    );
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("404s when the task does not exist", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(null);
    const res = await call("DELETE");
    expect(res.status).toBe(404);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("stops at the edit-access gate", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({
      ok: false,
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    } as any);
    const res = await call("DELETE");
    expect(res.status).toBe(403);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/tasks/:id dependsOn", () => {
  it("replaces the blocked-by set with same-project tasks", async () => {
    mockPrisma.task.count.mockResolvedValue(2);
    const res = await call("PATCH", { dependsOn: ["t-a", "t-b", "t-a", TASK_ID] });
    expect(res.status).toBe(200);
    // Deduped, and a self-edge is dropped before validating.
    expect(mockPrisma.task.count).toHaveBeenCalledWith({
      where: { id: { in: ["t-a", "t-b"] }, projectId: PROJECT_ID },
    });
    expect(mockPrisma.taskDependency.deleteMany).toHaveBeenCalledWith({
      where: { taskId: TASK_ID },
    });
    expect(mockPrisma.taskDependency.createMany).toHaveBeenCalledWith({
      data: [
        { taskId: TASK_ID, dependsOnTaskId: "t-a" },
        { taskId: TASK_ID, dependsOnTaskId: "t-b" },
      ],
    });
  });

  it("rejects a dependency on a task outside the project", async () => {
    mockPrisma.task.count.mockResolvedValue(0);
    const res = await call("PATCH", { dependsOn: ["foreign"] });
    expect(res.status).toBe(400);
    expect(mockPrisma.taskDependency.deleteMany).not.toHaveBeenCalled();
  });

  it("clears the set with an empty array", async () => {
    const res = await call("PATCH", { dependsOn: [] });
    expect(res.status).toBe(200);
    expect(mockPrisma.task.count).not.toHaveBeenCalled();
    expect(mockPrisma.taskDependency.deleteMany).toHaveBeenCalled();
    expect(mockPrisma.taskDependency.createMany).not.toHaveBeenCalled();
  });

  it("rejects a non-array dependsOn", async () => {
    const res = await call("PATCH", { dependsOn: "t-a" });
    expect(res.status).toBe(400);
  });
});

describe("GET /api/tasks/:id", () => {
  function taskRow(overrides: Record<string, unknown> = {}) {
    return {
      id: TASK_ID,
      title: "Ship it",
      status: "InProgress",
      dueAt: new Date("2026-11-01T00:00:00.000Z"),
      projectId: PROJECT_ID,
      project: { name: "Campus Compost", kind: "Standard" },
      assignees: [{ user: { id: "u1", firstName: "Ada", lastName: "Lovelace" } }],
      ...overrides,
    };
  }

  it("returns the minimal task card for a project member", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(taskRow());
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: TASK_ID,
      title: "Ship it",
      status: "InProgress",
      assignee: { name: "Ada Lovelace" },
      assignees: [{ id: "u1", name: "Ada Lovelace" }],
      projectName: "Campus Compost",
      projectId: PROJECT_ID,
      projectKind: "Standard",
      dueAt: "2026-11-01T00:00:00.000Z",
      sprintNumber: null,
      offeringName: null,
    });
  });

  it("names the sprint a task is planned in", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(taskRow({ sprintStartsOn: new Date("2026-11-30T00:00:00.000Z") }));
    vi.mocked(sprintAt).mockReturnValue({ number: 6 } as never);
    expect(await (await get()).json()).toMatchObject({ sprintNumber: 6 });
    expect(loadBoardSprintContext).toHaveBeenCalledWith(PROJECT_ID);
  });

  it("gives Education tasks an offering name and no sprint", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(
      taskRow({
        project: { name: "Education", kind: "EducationBoard" },
        sprintStartsOn: new Date("2026-11-30T00:00:00.000Z"),
        offeringId: "o1",
      }),
    );
    (mockPrisma as any).educationOffering = { findUnique: vi.fn().mockResolvedValue({ title: "Intro to Web" }) };
    const body = await (await get()).json();
    expect(body).toMatchObject({ sprintNumber: null, offeringName: "Intro to Web", projectKind: "EducationBoard" });
    expect(loadBoardSprintContext).not.toHaveBeenCalled();
  });

  it("returns every assignee so a block can show co-owners", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(
      taskRow({
        assignees: [
          { user: { id: "u1", firstName: "Ada", lastName: "Lovelace" } },
          { user: { id: "u2", firstName: "Grace", lastName: "Hall" } },
        ],
      }),
    );
    const body = await (await get()).json();
    expect(body.assignee).toEqual({ name: "Ada Lovelace" });
    expect(body.assignees).toEqual([
      { id: "u1", name: "Ada Lovelace" },
      { id: "u2", name: "Grace Hall" },
    ]);
  });

  it("returns assignee: null and dueAt: null when unset", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(taskRow({ assignees: [], dueAt: null }));
    const res = await get();
    expect(await res.json()).toMatchObject({ assignee: null, dueAt: null });
  });

  it("404s when the task doesn't exist", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(null);
    const res = await get();
    expect(res.status).toBe(404);
    expect(requireProjectEditAccess).not.toHaveBeenCalled();
  });

  it("uses the same project access gate as PATCH/DELETE", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(taskRow());
    vi.mocked(requireProjectEditAccess).mockResolvedValue({
      ok: false,
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    } as any);
    const res = await get();
    expect(res.status).toBe(403);
    expect(requireProjectEditAccess).toHaveBeenCalledWith(expect.anything(), PROJECT_ID);
  });
});
