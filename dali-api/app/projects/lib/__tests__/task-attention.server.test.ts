import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  taskFindUnique: vi.fn(),
  taskUpdate: vi.fn(),
  taskUpdateMany: vi.fn(),
  userFindUnique: vi.fn(),
  notify: vi.fn(),
  moveTask: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({
  prisma: {
    task: { findUnique: m.taskFindUnique, update: m.taskUpdate, updateMany: m.taskUpdateMany },
    user: { findUnique: m.userFindUnique },
  },
}));
vi.mock("~/lib/notify.server", () => ({ notify: m.notify }));
vi.mock("../task-status.server", () => ({ moveTask: m.moveTask }));

import { acknowledgeAttention, nudgeTask, TaskAttentionError, undoAutoClose } from "../task-attention.server";

const NOW = new Date("2026-11-23T15:00:00Z");
const DAY = 86_400_000;

function task(over: Record<string, unknown> = {}) {
  return {
    id: "t1",
    title: "Queue reports offline",
    status: "InProgress",
    projectId: "p1",
    archivedAt: null,
    activityAt: new Date(NOW.getTime() - 10 * DAY),
    attentionAckAt: null,
    nudgedAt: null,
    project: { kind: "Standard", name: "Trails" },
    assignees: [{ userId: "u2" }, { userId: "u3" }],
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.taskFindUnique.mockResolvedValue(task());
  m.taskUpdateMany.mockResolvedValue({ count: 1 });
  m.userFindUnique.mockResolvedValue({ firstName: "Ada", lastName: "Lovelace" });
  m.notify.mockResolvedValue({ inApp: 2, emailed: 0, slackDmed: 0 });
});

const reject = async (p: Promise<unknown>) => (await p.catch((e: unknown) => e)) as TaskAttentionError;

describe("nudgeTask", () => {
  it("notifies the assignees other than the actor through the registry event", async () => {
    m.taskFindUnique.mockResolvedValue(task({ assignees: [{ userId: "u1" }, { userId: "u2" }] }));
    await nudgeTask({ taskId: "t1", actorId: "u1", now: NOW });
    expect(m.notify).toHaveBeenCalledTimes(1);
    const arg = m.notify.mock.calls[0]![0];
    expect(arg.eventType).toBe("task.attention");
    expect(arg.createdByUserId).toBe("u1");
    expect(arg.recipients).toEqual([{ userId: "u2" }]);
    expect(arg.message.link).toBe("/projects/p1?side=task:t1");
    expect(arg.message.vars.itemTitle).toBe("Queue reports offline");
    expect(arg.message.vars.itemDetail).toBe(
      "Ada Lovelace is checking if you're still on this. It has been In progress for 10 days with no change.",
    );
  });

  it("claims the three day window atomically before notifying", async () => {
    await nudgeTask({ taskId: "t1", actorId: "u1", now: NOW });
    expect(m.taskUpdateMany).toHaveBeenCalledWith({
      where: { id: "t1", OR: [{ nudgedAt: null }, { nudgedAt: { lt: new Date(NOW.getTime() - 3 * DAY) } }] },
      data: { nudgedAt: NOW },
    });
  });

  it("refuses with 429 and sends nothing when the window is taken", async () => {
    m.taskUpdateMany.mockResolvedValue({ count: 0 });
    const err = await reject(nudgeTask({ taskId: "t1", actorId: "u1", now: NOW }));
    expect(err).toBeInstanceOf(TaskAttentionError);
    expect(err.status).toBe(429);
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("puts the previous nudgedAt back when delivery fails", async () => {
    const earlier = new Date(NOW.getTime() - 9 * DAY);
    m.taskFindUnique.mockResolvedValue(task({ nudgedAt: earlier }));
    m.notify.mockRejectedValue(new Error("down"));
    await expect(nudgeTask({ taskId: "t1", actorId: "u1", now: NOW })).rejects.toThrow("down");
    expect(m.taskUpdateMany).toHaveBeenLastCalledWith({ where: { id: "t1", nudgedAt: NOW }, data: { nudgedAt: earlier } });
  });

  it.each([
    ["a missing task", null, 404],
    ["a Done task", task({ status: "Done" }), 400],
    ["a Backlog task", task({ status: "Backlog" }), 400],
    ["an archived task", task({ archivedAt: NOW }), 400],
    ["an unassigned task", task({ assignees: [] }), 400],
    ["a task only the actor is on", task({ assignees: [{ userId: "u1" }] }), 400],
    ["an outreach card", task({ project: { kind: "AlumniOutreach", name: "x" } }), 400],
  ])("rejects %s", async (_name, row, status) => {
    m.taskFindUnique.mockResolvedValue(row);
    const err = await reject(nudgeTask({ taskId: "t1", actorId: "u1", now: NOW }));
    expect(err.status).toBe(status);
    expect(m.taskUpdateMany).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });
});

describe("acknowledgeAttention", () => {
  it("stamps attentionAckAt on an open task without touching activityAt", async () => {
    await expect(acknowledgeAttention({ taskId: "t1", now: NOW })).resolves.toEqual(NOW);
    expect(m.taskUpdateMany).toHaveBeenCalledWith({
      where: { id: "t1", archivedAt: null, status: { in: ["Todo", "InProgress", "InReview"] } },
      data: { attentionAckAt: NOW },
    });
  });

  it("rejects a closed, archived or missing task", async () => {
    m.taskUpdateMany.mockResolvedValue({ count: 0 });
    expect((await reject(acknowledgeAttention({ taskId: "t1", now: NOW }))).status).toBe(400);
  });
});

describe("undoAutoClose", () => {
  it("restores Backlog, clears the marker and unarchives", async () => {
    m.taskFindUnique.mockResolvedValue({ id: "t1", status: "Cancelled", autoClosedAt: NOW });
    await undoAutoClose({ taskId: "t1", actorId: "u1" });
    expect(m.moveTask).toHaveBeenCalledWith({ taskId: "t1", actorId: "u1", status: "Backlog", quiet: true });
    expect(m.taskUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { autoClosedAt: null, archivedAt: null } });
  });

  it.each([
    ["a task closed by hand", { id: "t1", status: "Cancelled", autoClosedAt: null }, 400],
    ["a task that was reopened", { id: "t1", status: "Todo", autoClosedAt: NOW }, 400],
    ["a missing task", null, 404],
  ])("rejects %s", async (_name, row, status) => {
    m.taskFindUnique.mockResolvedValue(row);
    expect((await reject(undoAutoClose({ taskId: "t1", actorId: "u1" }))).status).toBe(status);
    expect(m.moveTask).not.toHaveBeenCalled();
  });
});
