import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("../task-notifications.server", () => ({ notifyTaskComment: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { notifyTaskComment } from "../task-notifications.server";
import { addTaskComment } from "../task-comments.server";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  $transaction: Fn;
  task: { findUnique: Fn; update: Fn };
  taskComment: { create: Fn };
};

const row = { id: "c1", body: "hi", createdAt: new Date(), author: { id: "u1" } };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.task.findUnique.mockResolvedValue({ projectId: "p1" });
  db.task.update.mockResolvedValue({});
  db.taskComment.create.mockResolvedValue(row);
});

describe("addTaskComment", () => {
  it("creates the comment, bumps activityAt, emits and notifies", async () => {
    const out = await addTaskComment({ taskId: "t1", authorId: "u1", body: "hi" });
    expect(out).toBe(row);
    expect(db.taskComment.create.mock.calls[0]![0].data).toEqual({ taskId: "t1", authorId: "u1", body: "hi" });
    expect(db.task.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { activityAt: expect.any(Date) } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "task.comment.created",
      entityId: "t1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", commentId: "c1" },
    });
    expect(notifyTaskComment).toHaveBeenCalledWith({ taskId: "t1", authorId: "u1", body: "hi" });
  });

  it("skips the notification when quiet", async () => {
    await addTaskComment({ taskId: "t1", authorId: "u1", body: "hi", quiet: true });
    expect(emit).toHaveBeenCalledOnce();
    expect(notifyTaskComment).not.toHaveBeenCalled();
  });

  it("emits nothing and does not notify when the write throws", async () => {
    db.task.update.mockRejectedValueOnce(new Error("db down"));
    await expect(addTaskComment({ taskId: "t1", authorId: "u1", body: "hi" })).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
    expect(notifyTaskComment).not.toHaveBeenCalled();
  });

  it("uses a passed transaction", async () => {
    const tx = { taskComment: { create: vi.fn().mockResolvedValue(row) }, task: { update: vi.fn() } };
    await addTaskComment({ taskId: "t1", authorId: "u1", body: "hi" }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.taskComment.create).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "task.comment.created" }));
  });
});
