import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireProjectEditAccess: vi.fn(),
  requireAuth: vi.fn(),
  forbidden: () => Response.json({ error: "Forbidden" }, { status: 403 }),
}));
vi.mock("~/projects/lib/task-sprint.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/task-sprint.server")>()),
  loadBoardSprintContext: vi.fn().mockResolvedValue(null),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/projects/lib/github-task-sync", () => ({ closeIssueForTask: vi.fn(), syncIssueForTask: vi.fn() }));
vi.mock("~/projects/lib/project-team.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/project-team.server")>()),
  offTeamUserIds: vi.fn(async (_projectId: string, ids: readonly string[]) => ids.filter((id) => id.startsWith("off"))),
}));
vi.mock("~/projects/lib/task-notifications.server", () => ({
  notifyTaskStatusChanged: vi.fn().mockResolvedValue(undefined),
}));

import { requireAuth, requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { action } from "~/projects/routes/api.tasks.$id.move";

const mockTask = (prisma as unknown as {
  task: { findUnique: ReturnType<typeof vi.fn>; findFirst: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
}).task;
const mockPrisma = prisma as unknown as {
  taskAssignee: { findFirst: ReturnType<typeof vi.fn>; createMany: ReturnType<typeof vi.fn> };
};

function move(body: unknown) {
  const request = new Request("http://localhost/api/tasks/t1/move", { method: "POST", body: JSON.stringify(body) });
  return action({ request, params: { id: "t1" } } as never) as Promise<Response>;
}

beforeEach(() => {
  (prisma as unknown as { $transaction: unknown }).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  mockTask.findUnique = vi.fn().mockResolvedValue({
    id: "t1",
    githubIssueNumber: null,
    projectId: "p1",
    status: "Todo",
    sprintStartsOn: new Date("2026-10-05"),
    dueAt: new Date("2026-10-11"),
    dueAtDefault: false,
    project: { kind: "Standard" },
    assignees: [{ userId: "u9" }],
  });
  mockTask.findFirst = vi.fn().mockResolvedValue({ position: 4 });
  mockTask.update = vi.fn().mockResolvedValue({});
});

describe("POST /api/tasks/:id/move", () => {
  it("appends to the column when only a status is sent", async () => {
    expect((await move({ status: "Done" })).status).toBe(200);
    expect(mockTask.findFirst.mock.calls[0]![0].where).toEqual({ projectId: "p1", status: "Done" });
    expect(mockTask.update.mock.calls[0]![0].data).toMatchObject({ status: "Done", position: 5 });
  });

  it("starts an empty column at zero", async () => {
    mockTask.findFirst = vi.fn().mockResolvedValue(null);
    await move({ status: "Done" });
    expect(mockTask.update.mock.calls[0]![0].data).toMatchObject({ position: 0 });
  });

  it("keeps honoring an explicit position", async () => {
    await move({ status: "Done", position: 2 });
    expect(mockTask.findFirst).not.toHaveBeenCalled();
    expect(mockTask.update.mock.calls[0]![0].data).toMatchObject({ position: 2 });
  });

  it("accepts the mobile body { status, position: 0 } and writes position 0", async () => {
    const res = await move({ status: "Done", position: 0 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, autoAssignedUserId: null });
    expect(mockTask.update.mock.calls[0]![0].data).toMatchObject({ status: "Done", position: 0 });
  });

  it("rejects a position that isn't a number", async () => {
    expect((await move({ status: "Done", position: "2" })).status).toBe(400);
  });
});

describe("POST /api/tasks/:id/move access and auto-assign", () => {
  const denied = Response.json({ error: "Forbidden" }, { status: 403 });
  beforeEach(() => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: denied } as never);
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u2" } } as never);
    mockPrisma.taskAssignee.findFirst = vi.fn().mockResolvedValue({ taskId: "t1" });
  });

  it("lets an unstaffed assignee mark their own task Done", async () => {
    const res = await move({ status: "Done", position: 0 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, canReopen: false });
    expect(mockPrisma.taskAssignee.findFirst).toHaveBeenCalledWith({
      where: { taskId: "t1", userId: "u2" },
      select: { taskId: true },
    });
  });

  it("keeps an assignee from any other move, including reorders", async () => {
    expect((await move({ status: "InProgress" })).status).toBe(403);
    expect((await move({ status: "Done", orderedIds: ["t1"] })).status).toBe(403);
    expect(mockTask.update).not.toHaveBeenCalled();
  });

  it("still refuses someone who is neither on the project nor an assignee", async () => {
    mockPrisma.taskAssignee.findFirst = vi.fn().mockResolvedValue(null);
    expect(await move({ status: "Done" })).toBe(denied);
  });

  it("reports the actor as auto-assigned when an unassigned task moves to In progress", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
    mockPrisma.taskAssignee.createMany = vi.fn().mockResolvedValue({ count: 1 });
    mockTask.findUnique = vi.fn().mockResolvedValue({
      id: "t1",
      githubIssueNumber: null,
      projectId: "p1",
      status: "Todo",
      sprintStartsOn: new Date("2026-10-05"),
      dueAt: new Date("2026-10-11"),
      dueAtDefault: false,
      project: { kind: "Standard" },
      assignees: [],
    });
    const body = await (await move({ status: "InProgress" })).json();
    expect(body).toEqual({ ok: true, autoAssignedUserId: "u1" });
  });

  it("moves the task but reports no one auto-assigned when the mover is off the project team", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "off-admin" } } } as never);
    mockPrisma.taskAssignee.createMany = vi.fn().mockResolvedValue({ count: 0 });
    mockTask.findUnique = vi.fn().mockResolvedValue({
      id: "t1",
      githubIssueNumber: null,
      projectId: "p1",
      status: "Todo",
      sprintStartsOn: new Date("2026-10-05"),
      dueAt: new Date("2026-10-11"),
      dueAtDefault: false,
      project: { kind: "Standard" },
      assignees: [],
    });
    const body = await (await move({ status: "InProgress" })).json();
    expect(body).toEqual({ ok: true, autoAssignedUserId: null });
    expect(mockPrisma.taskAssignee.createMany).not.toHaveBeenCalled();
  });
});
