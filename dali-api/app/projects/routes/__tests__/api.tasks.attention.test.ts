import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  requireProjectEditAccess: vi.fn(),
  requireAuth: vi.fn(),
  taskFindUnique: vi.fn(),
  assigneeFindFirst: vi.fn(),
  nudgeTask: vi.fn(),
  acknowledgeAttention: vi.fn(),
  undoAutoClose: vi.fn(),
}));

vi.mock("~/lib/auth", () => ({
  requireProjectEditAccess: m.requireProjectEditAccess,
  requireAuth: m.requireAuth,
}));
vi.mock("~/lib/db.server", () => ({
  prisma: { task: { findUnique: m.taskFindUnique }, taskAssignee: { findFirst: m.assigneeFindFirst } },
}));
vi.mock("~/lib/cors", () => ({ withCors: (_r: Request, res: Response) => res, handlePreflight: () => null }));
vi.mock("~/projects/lib/task-attention.server", async () => {
  class TaskAttentionError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return {
    TaskAttentionError,
    nudgeTask: m.nudgeTask,
    acknowledgeAttention: m.acknowledgeAttention,
    undoAutoClose: m.undoAutoClose,
  };
});

import { action as nudge } from "~/projects/routes/api.tasks.$id.nudge";
import { action as ack } from "~/projects/routes/api.tasks.$id.attention-ack";
import { action as undo } from "~/projects/routes/api.tasks.$id.undo-auto-close";
import { TaskAttentionError } from "~/projects/lib/task-attention.server";

const call = (fn: (args: never) => Promise<Response>, method = "POST") =>
  fn({ request: new Request("http://localhost/x", { method }), params: { id: "t1" } } as never) as Promise<Response>;

const denied = () => ({ ok: false, response: Response.json({ error: "Forbidden" }, { status: 403 }) });

beforeEach(() => {
  vi.clearAllMocks();
  m.taskFindUnique.mockResolvedValue({ projectId: "p1" });
  m.requireProjectEditAccess.mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } });
});

describe.each([
  ["nudge", nudge, m.nudgeTask],
  ["attention-ack", ack, m.acknowledgeAttention],
  ["undo-auto-close", undo, m.undoAutoClose],
])("POST /api/tasks/:id/%s", (_name, fn, service) => {
  it("rejects other methods", async () => {
    expect((await call(fn, "GET")).status).toBe(405);
    expect(service).not.toHaveBeenCalled();
  });

  it("404s for an unknown task", async () => {
    m.taskFindUnique.mockResolvedValue(null);
    expect((await call(fn)).status).toBe(404);
  });

  it("maps a service error to its status and message", async () => {
    service.mockRejectedValue(new TaskAttentionError("Too soon", 429));
    m.requireAuth.mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } }, user: { sub: "u1" } });
    m.assigneeFindFirst.mockResolvedValue({ taskId: "t1" });
    const res = await call(fn);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "Too soon" });
  });
});

describe("access", () => {
  it("nudge needs project edit access", async () => {
    m.requireProjectEditAccess.mockResolvedValue(denied());
    expect((await call(nudge)).status).toBe(403);
    expect(m.nudgeTask).not.toHaveBeenCalled();
  });

  it("undo needs project edit access", async () => {
    m.requireProjectEditAccess.mockResolvedValue(denied());
    expect((await call(undo)).status).toBe(403);
    expect(m.undoAutoClose).not.toHaveBeenCalled();
  });

  it("acknowledging lets an assignee without edit access through", async () => {
    m.requireProjectEditAccess.mockResolvedValue(denied());
    m.requireAuth.mockResolvedValue({ ok: true, user: { sub: "u9" } });
    m.assigneeFindFirst.mockResolvedValue({ taskId: "t1" });
    m.acknowledgeAttention.mockResolvedValue(new Date("2026-11-23T15:00:00Z"));
    const res = await call(ack);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, attentionAckAt: "2026-11-23T15:00:00.000Z" });
    expect(m.assigneeFindFirst).toHaveBeenCalledWith({ where: { taskId: "t1", userId: "u9" }, select: { taskId: true } });
  });

  it("acknowledging refuses someone who is neither an editor nor an assignee", async () => {
    m.requireProjectEditAccess.mockResolvedValue(denied());
    m.requireAuth.mockResolvedValue({ ok: true, user: { sub: "u9" } });
    m.assigneeFindFirst.mockResolvedValue(null);
    expect((await call(ack)).status).toBe(403);
    expect(m.acknowledgeAttention).not.toHaveBeenCalled();
  });

  it("nudge passes the signed-in member as the actor", async () => {
    m.nudgeTask.mockResolvedValue({ notified: 2 });
    const res = await call(nudge);
    expect(await res.json()).toEqual({ ok: true, notified: 2 });
    expect(m.nudgeTask).toHaveBeenCalledWith({ taskId: "t1", actorId: "u1" });
  });

  it("undo passes the signed-in member as the actor", async () => {
    m.undoAutoClose.mockResolvedValue(undefined);
    expect((await call(undo)).status).toBe(200);
    expect(m.undoAutoClose).toHaveBeenCalledWith({ taskId: "t1", actorId: "u1" });
  });
});
