import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("../github-task-sync", () => ({ closeIssueForTask: vi.fn().mockResolvedValue(undefined), syncIssueForTask: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../project-team.server", async (orig) => ({
  ...(await orig<typeof import("../project-team.server")>()),
  offTeamUserIds: vi.fn(async (_projectId: string, ids: readonly string[]) => ids.filter((id) => id.startsWith("off"))),
}));
vi.mock("../task-notifications.server", () => ({ notifyTaskStatusChanged: vi.fn().mockResolvedValue(undefined) }));

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../task-sprint.server", async (orig) => ({
  ...(await orig<typeof import("../task-sprint.server")>()),
  loadBoardSprintContext: vi.fn().mockResolvedValue(null),
}));

import { prisma } from "~/lib/db.server";
import { loadBoardSprintContext } from "../task-sprint.server";
import { ms, sprintContext } from "./helpers/sprint-context";
import { closeIssueForTask, syncIssueForTask } from "../github-task-sync";
import { emit } from "~/lib/events/emit.server";
import { notifyTaskStatusChanged } from "../task-notifications.server";
import { moveTask, TaskMoveError } from "../task-status.server";

const db = prisma as unknown as {
  task: Record<"findUnique" | "findFirst" | "findMany" | "update", ReturnType<typeof vi.fn>>;
  taskAssignee: Record<"createMany", ReturnType<typeof vi.fn>>;
  $transaction: ReturnType<typeof vi.fn>;
};

function taskRow(over: Record<string, unknown> = {}) {
  return {
    id: "t1",
    githubIssueNumber: null,
    projectId: "p1",
    status: "Todo",
    sprintStartsOn: new Date(ms("2026-10-05")),
    dueAt: new Date(ms("2026-10-11")),
    dueAtDefault: false,
    project: { kind: "Standard" },
    assignees: [{ userId: "u9" }],
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.task.findUnique.mockResolvedValue(taskRow());
  db.task.findFirst.mockResolvedValue({ position: 4 });
  db.task.update.mockResolvedValue({});
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.taskAssignee.createMany.mockResolvedValue({ count: 1 });
  vi.mocked(loadBoardSprintContext).mockResolvedValue(null);
});

describe("moveTask", () => {
  it("404s a missing task", async () => {
    db.task.findUnique.mockResolvedValue(null);
    await expect(moveTask({ taskId: "t1", actorId: "u1", status: "Done" })).rejects.toMatchObject({ status: 404 });
  });

  it("appends to the column and stamps activityAt on a status change", async () => {
    const out = await moveTask({ taskId: "t1", actorId: "u1", status: "InProgress" });
    expect(out).toMatchObject({ previousStatus: "Todo", newStatus: "InProgress", position: 5 });
    const data = db.task.update.mock.calls[0]![0].data;
    expect(data).toMatchObject({ status: "InProgress", position: 5 });
    expect(data.activityAt).toBeInstanceOf(Date);
  });

  it("leaves activityAt alone when the status is unchanged", async () => {
    await moveTask({ taskId: "t1", actorId: "u1", status: "Todo" });
    expect(db.task.update.mock.calls[0]![0].data).not.toHaveProperty("activityAt");
    expect(notifyTaskStatusChanged).not.toHaveBeenCalled();
  });

  it("honors an explicit position of 0", async () => {
    await moveTask({ taskId: "t1", actorId: "u1", status: "Done", position: 0 });
    expect(db.task.findFirst).not.toHaveBeenCalled();
    expect(db.task.update.mock.calls[0]![0].data).toMatchObject({ status: "Done", position: 0 });
  });

  it("notifies on a status change, with the actor passed so they are excluded", async () => {
    await moveTask({ taskId: "t1", actorId: "u1", status: "Done" });
    expect(notifyTaskStatusChanged).toHaveBeenCalledWith("t1", "u1", "Done");
  });

  it("closes a linked issue as completed on Done", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ githubIssueNumber: 7 }));
    await moveTask({ taskId: "t1", actorId: "u1", status: "Done" });
    expect(closeIssueForTask).toHaveBeenCalledWith("t1", "completed");
    expect(syncIssueForTask).not.toHaveBeenCalled();
  });

  it("closes a linked issue as not_planned on Cancelled", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ githubIssueNumber: 7 }));
    await moveTask({ taskId: "t1", actorId: "u1", status: "Cancelled" });
    expect(closeIssueForTask).toHaveBeenCalledWith("t1", "not_planned");
  });

  it("syncs a linked issue for any other status", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ githubIssueNumber: 7 }));
    await moveTask({ taskId: "t1", actorId: "u1", status: "InReview" });
    expect(syncIssueForTask).toHaveBeenCalledWith("t1");
    expect(closeIssueForTask).not.toHaveBeenCalled();
  });

  it("makes no GitHub call for an unlinked task", async () => {
    await moveTask({ taskId: "t1", actorId: "u1", status: "Done" });
    expect(closeIssueForTask).not.toHaveBeenCalled();
    expect(syncIssueForTask).not.toHaveBeenCalled();
  });

  it("renumbers orderedIds and only stamps the dragged task", async () => {
    db.task.findMany.mockResolvedValue([{ id: "a", projectId: "p1" }, { id: "t1", projectId: "p1" }]);
    const out = await moveTask({ taskId: "t1", actorId: "u1", status: "Done", orderedIds: ["a", "t1"] });
    expect(out.position).toBe(1);
    const calls = db.task.update.mock.calls.map((c) => c[0]);
    expect(calls[0]).toEqual({ where: { id: "a" }, data: { position: 0 } });
    expect(calls[1].data).toMatchObject({ status: "Done", position: 1 });
    expect(calls[1].data.activityAt).toBeInstanceOf(Date);
  });

  it("rejects orderedIds that omit the task", async () => {
    await expect(
      moveTask({ taskId: "t1", actorId: "u1", status: "Done", orderedIds: ["a"] }),
    ).rejects.toMatchObject({ status: 400, message: "orderedIds must include the moved task" });
  });

  it("rejects orderedIds from another project", async () => {
    db.task.findMany.mockResolvedValue([{ id: "a", projectId: "p2" }, { id: "t1", projectId: "p1" }]);
    await expect(
      moveTask({ taskId: "t1", actorId: "u1", status: "Done", orderedIds: ["a", "t1"] }),
    ).rejects.toBeInstanceOf(TaskMoveError);
    expect(db.task.update).not.toHaveBeenCalled();
  });
});

describe("moveTask events", () => {
  it("emits task.status.changed with from, to and the project, attributed to the mover", async () => {
    const request = new Request("http://x");
    await moveTask({ taskId: "t1", actorId: "u1", status: "Done", request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "task.status.changed",
      entityId: "t1",
      actor: { kind: "member", userId: "u1" },
      data: { from: "Todo", to: "Done", projectId: "p1" },
      request,
    });
  });

  it("emits nothing for a reorder within a column", async () => {
    await moveTask({ taskId: "t1", actorId: "u1", status: "Todo", position: 0 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("writes and emits in one transaction", async () => {
    await moveTask({ taskId: "t1", actorId: "u1", status: "Done" });
    expect(db.$transaction).toHaveBeenCalledOnce();
  });

  it("joins a caller's transaction instead of opening one", async () => {
    const tx = { task: { update: vi.fn().mockResolvedValue({}) }, taskAssignee: { createMany: vi.fn() } };
    await moveTask({ taskId: "t1", actorId: "u1", status: "Done" }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.task.update).toHaveBeenCalledOnce();
    expect(db.task.update).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "task.status.changed" }));
  });

  it("skips the emit, notify and GitHub sync when the write fails", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ githubIssueNumber: 7 }));
    db.task.update.mockRejectedValue(new Error("write failed"));
    await expect(moveTask({ taskId: "t1", actorId: "u1", status: "Done" })).rejects.toThrow("write failed");
    expect(emit).not.toHaveBeenCalled();
    expect(notifyTaskStatusChanged).not.toHaveBeenCalled();
    expect(closeIssueForTask).not.toHaveBeenCalled();
  });

  it("holds notify and GitHub sync until the transaction commits", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ githubIssueNumber: 7 }));
    let seenDuringTx: number[] = [];
    db.$transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      const out = await fn(db);
      seenDuringTx = [vi.mocked(notifyTaskStatusChanged).mock.calls.length, vi.mocked(closeIssueForTask).mock.calls.length];
      return out;
    });
    await moveTask({ taskId: "t1", actorId: "u1", status: "Done" });
    expect(seenDuringTx).toEqual([0, 0]);
    expect(notifyTaskStatusChanged).toHaveBeenCalledOnce();
    expect(closeIssueForTask).toHaveBeenCalledOnce();
  });
});

describe("moveTask without a member actor", () => {
  beforeEach(() => {
    db.task.findUnique.mockResolvedValue(taskRow({ assignees: [] }));
  });

  it("emits as the system, assigns nobody and notifies with no actor", async () => {
    const out = await moveTask({ taskId: "t1", actorId: null, status: "InProgress" });
    expect(out.autoAssignedUserId).toBeNull();
    expect(db.taskAssignee.createMany).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "task.status.changed",
      entityId: "t1",
      actor: { kind: "system" },
      data: { from: "Todo", to: "InProgress", projectId: "p1" },
      request: undefined,
    });
    expect(notifyTaskStatusChanged).toHaveBeenCalledWith("t1", null, "InProgress");
  });

  it("skips notify and GitHub sync when quiet, still emitting", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ githubIssueNumber: 5 }));
    await moveTask({ taskId: "t1", actorId: null, status: "Done", quiet: true });
    expect(emit).toHaveBeenCalledOnce();
    expect(notifyTaskStatusChanged).not.toHaveBeenCalled();
    expect(closeIssueForTask).not.toHaveBeenCalled();
  });
});

describe("moveTask auto-assign event", () => {
  it("emits task.assignees.changed before the status event when the mover is auto-assigned", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ assignees: [] }));
    await moveTask({ taskId: "t1", actorId: "u1", status: "InProgress" });
    expect(vi.mocked(emit).mock.calls.map((c) => c[1].type)).toEqual([
      "task.assignees.changed",
      "task.status.changed",
    ]);
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      entityId: "t1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", added: ["u1"], removed: [] },
    });
  });
});

describe("moveTask planning side effects", () => {
  const sideEffect = () => db.task.update.mock.calls.map((c) => c[0]).find((c) => !("status" in c.data));

  it("assigns the actor when an unassigned task moves to In progress, with no feature flag involved", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ assignees: [] }));
    const out = await moveTask({ taskId: "t1", actorId: "u1", status: "InProgress" });
    expect(db.taskAssignee.createMany).toHaveBeenCalledWith({
      data: [{ taskId: "t1", userId: "u1" }],
      skipDuplicates: true,
    });
    expect(out.autoAssignedUserId).toBe("u1");
  });

  it("still moves the task but assigns no one when the mover is off the project team", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ assignees: [] }));
    const out = await moveTask({ taskId: "t1", actorId: "off-admin", status: "InProgress" });
    expect(out.newStatus).toBe("InProgress");
    expect(out.autoAssignedUserId).toBeNull();
    expect(db.taskAssignee.createMany).not.toHaveBeenCalled();
    expect(vi.mocked(emit).mock.calls.map((c) => c[1].type)).not.toContain("task.assignees.changed");
  });

  it("does not assign when the task has an assignee, or the move is not to In progress", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ assignees: [{ userId: "u2" }] }));
    expect((await moveTask({ taskId: "t1", actorId: "u1", status: "InProgress" })).autoAssignedUserId).toBeNull();
    db.task.findUnique.mockResolvedValue(taskRow({ assignees: [] }));
    expect((await moveTask({ taskId: "t1", actorId: "u1", status: "Todo", position: 0 })).autoAssignedUserId).toBeNull();
    expect((await moveTask({ taskId: "t1", actorId: "u1", status: "InReview" })).autoAssignedUserId).toBeNull();
    expect(db.taskAssignee.createMany).not.toHaveBeenCalled();
  });

  it("puts a task leaving Backlog into the current sprint and fills its default deadline", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(sprintContext());
    db.task.findUnique.mockResolvedValue(taskRow({ status: "Backlog", sprintStartsOn: null, dueAt: null }));
    await moveTask({ taskId: "t1", actorId: "u1", status: "Todo" });
    expect(sideEffect()!.data).toEqual({
      sprintStartsOn: new Date(ms("2026-10-05")),
      dueAt: new Date(ms("2026-10-11")),
      dueAtDefault: true,
    });
  });

  it("puts an undone task back as it was, with no sprint, deadline or assignee filled in", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(sprintContext());
    db.task.findUnique.mockResolvedValue(taskRow({ status: "Done", sprintStartsOn: null, dueAt: null, assignees: [] }));
    await moveTask({ taskId: "t1", actorId: "u1", status: "InProgress", undoDone: true });
    expect(sideEffect()).toBeUndefined();
    expect(db.taskAssignee.createMany).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, expect.objectContaining({ data: { from: "Done", to: "InProgress", projectId: "p1" } }));
  });

  it("only skips the fill for a task that was finished", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(sprintContext());
    db.task.findUnique.mockResolvedValue(taskRow({ status: "Backlog", sprintStartsOn: null, dueAt: null }));
    await moveTask({ taskId: "t1", actorId: "u1", status: "Todo", undoDone: true });
    expect(sideEffect()!.data).toMatchObject({ dueAtDefault: true });
  });

  it("clears the sprint and a default deadline when a task goes back to Backlog, keeping a hand-set one", async () => {
    db.task.findUnique.mockResolvedValue(taskRow({ dueAtDefault: true }));
    await moveTask({ taskId: "t1", actorId: "u1", status: "Backlog" });
    expect(sideEffect()!.data).toEqual({ sprintStartsOn: null, dueAt: null, dueAtDefault: false });
    db.task.update.mockClear();
    db.task.findUnique.mockResolvedValue(taskRow({ dueAtDefault: false }));
    await moveTask({ taskId: "t1", actorId: "u1", status: "Backlog" });
    expect(sideEffect()!.data).toEqual({ sprintStartsOn: null });
  });
});

describe("moveTask on the alumni outreach board", () => {
  beforeEach(() => {
    db.task.findUnique.mockResolvedValue(taskRow({ assignees: [], project: { kind: "AlumniOutreach" } }));
  });

  it("rejects a move to Backlog without writing", async () => {
    await expect(moveTask({ taskId: "t1", actorId: "u1", status: "Backlog" })).rejects.toMatchObject({ status: 400 });
    expect(db.task.update).not.toHaveBeenCalled();
  });

  it("assigns the mover on Asked", async () => {
    const out = await moveTask({ taskId: "t1", actorId: "u1", status: "InProgress" });
    expect(out.autoAssignedUserId).toBe("u1");
  });

  it("never fills a default deadline", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(sprintContext({ kind: "AlumniOutreach" }));
    db.task.findUnique.mockResolvedValue(
      taskRow({ status: "Backlog", sprintStartsOn: null, dueAt: null, assignees: [{ userId: "u2" }], project: { kind: "AlumniOutreach" } }),
    );
    await moveTask({ taskId: "t1", actorId: "u1", status: "Todo" });
    const written = db.task.update.mock.calls.map((c) => c[0].data);
    expect(written.some((d: Record<string, unknown>) => "dueAt" in d)).toBe(false);
  });
});
