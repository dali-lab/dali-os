import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../github-task-sync", () => ({ syncIssueForTask: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../education-board.server", () => ({ isLinkableOffering: vi.fn().mockResolvedValue(true) }));
vi.mock("../task-notifications.server", () => ({ notifyTaskAssigned: vi.fn().mockResolvedValue(undefined) }));

vi.mock("../task-sprint.server", async (orig) => ({
  ...(await orig<typeof import("../task-sprint.server")>()),
  loadBoardSprintContext: vi.fn().mockResolvedValue(null),
  isProductTrackingOn: vi.fn().mockResolvedValue(false),
}));

import { prisma, Prisma } from "~/lib/db.server";
import { isProductTrackingOn, loadBoardSprintContext } from "../task-sprint.server";
import { ms, sprintContext } from "./helpers/sprint-context";
import { logAuditEvent } from "~/lib/audit";
import { syncIssueForTask } from "../github-task-sync";
import { notifyTaskAssigned } from "../task-notifications.server";
import { isLinkableOffering } from "../education-board.server";
import { deleteTask, TaskUpdateError, updateTask } from "../task-update.server";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  $transaction: Fn;
  task: { findUnique: Fn; count: Fn; delete: Fn };
  userStory: { findUnique: Fn };
  epic: { findUnique: Fn };
  educationOffering: { findUnique: Fn };
  educationSession: { findFirst: Fn };
  project: { findUnique: Fn };
};

const tx = {
  task: { update: vi.fn() },
  taskAssignee: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
  taskDependency: { deleteMany: vi.fn(), createMany: vi.fn() },
};

function baseTask(over: Record<string, unknown> = {}) {
  return {
    id: "t1",
    githubIssueNumber: null,
    projectId: "p1",
    epicId: null,
    storyId: null,
    status: "Todo",
    sprintStartsOn: new Date(ms("2026-10-05")),
    dueAtDefault: false,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadBoardSprintContext).mockResolvedValue(null);
  vi.mocked(isProductTrackingOn).mockResolvedValue(false);
  db.task.findUnique.mockResolvedValue(baseTask());
  tx.taskAssignee.findMany.mockResolvedValue([]);
  db.$transaction = vi.fn(async (arg: unknown) =>
    typeof arg === "function" ? (arg as (t: typeof tx) => Promise<unknown>)(tx) : Promise.all(arg as unknown[]),
  );
});

describe("updateTask", () => {
  it("404s a missing task", async () => {
    db.task.findUnique.mockResolvedValue(null);
    await expect(updateTask({ taskId: "t1", actorId: "u1", patch: { title: "x" } })).rejects.toMatchObject({ status: 404 });
  });

  it("is a no-op for an empty patch", async () => {
    expect(await updateTask({ taskId: "t1", actorId: "u1", patch: {} })).toEqual({ noop: true });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("bumps activityAt with every write", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { title: "New" } });
    expect(tx.task.update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { title: "New", activityAt: expect.any(Date) },
    });
  });

  it("writes explicit nulls to clear fields", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dueAt: null, description: null } });
    expect(tx.task.update.mock.calls[0]![0].data).toMatchObject({ dueAt: null, description: null });
  });

  it("clears the checklist with the JSON null sentinel", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { checklist: [] } });
    expect(tx.task.update.mock.calls[0]![0].data.checklist).toBe(Prisma.JsonNull);
  });

  it("lets a story pin its epic over a contradictory epic", async () => {
    db.userStory.findUnique.mockResolvedValue({ epicId: "e-A", epic: { projectId: "p1" } });
    await updateTask({ taskId: "t1", actorId: "u1", patch: { storyId: "s1", epicId: "e-ignored" } });
    expect(tx.task.update.mock.calls[0]![0].data).toMatchObject({ epicId: "e-A", storyId: "s1" });
  });

  it("drops a story that no longer fits a new epic", async () => {
    db.task.findUnique.mockResolvedValue(baseTask({ epicId: "e-A", storyId: "s1" }));
    db.userStory.findUnique.mockResolvedValue({ epicId: "e-A", epic: { projectId: "p1" } });
    db.epic.findUnique.mockResolvedValue({ projectId: "p1" });
    await updateTask({ taskId: "t1", actorId: "u1", patch: { epicId: "e-B" } });
    expect(tx.task.update.mock.calls[0]![0].data).toMatchObject({ epicId: "e-B", storyId: null });
  });

  it("rejects an epic from another project", async () => {
    db.epic.findUnique.mockResolvedValue({ projectId: "other" });
    await expect(updateTask({ taskId: "t1", actorId: "u1", patch: { epicId: "e1" } })).rejects.toMatchObject({
      status: 400,
      message: "Epic is not part of this project",
    });
  });

  it("rejects a story from another project", async () => {
    db.userStory.findUnique.mockResolvedValue({ epicId: "e", epic: { projectId: "other" } });
    await expect(updateTask({ taskId: "t1", actorId: "u1", patch: { storyId: "s1" } })).rejects.toBeInstanceOf(TaskUpdateError);
  });

  it("rejects dependencies outside the project", async () => {
    db.task.count.mockResolvedValue(1);
    await expect(
      updateTask({ taskId: "t1", actorId: "u1", patch: { dependsOnTaskIds: ["a", "b"] } }),
    ).rejects.toMatchObject({ status: 400, message: "Invalid dependency target" });
  });

  it("replaces dependencies, dropping self and duplicates", async () => {
    db.task.count.mockResolvedValue(1);
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dependsOnTaskIds: ["a", "a", "t1"] } });
    expect(tx.taskDependency.createMany).toHaveBeenCalledWith({ data: [{ taskId: "t1", dependsOnTaskId: "a" }] });
  });

  it("notifies only newly added assignees", async () => {
    tx.taskAssignee.findMany.mockResolvedValue([{ userId: "u2" }]);
    await updateTask({ taskId: "t1", actorId: "u1", patch: { assigneeUserIds: ["u2", "u3"] } });
    expect(notifyTaskAssigned).toHaveBeenCalledWith({ taskId: "t1", addedUserIds: ["u3"], actorUserId: "u1" });
  });

  it("syncs a linked task only for fields the issue shows", async () => {
    db.task.findUnique.mockResolvedValue(baseTask({ githubIssueNumber: 5 }));
    await updateTask({ taskId: "t1", actorId: "u1", patch: { startsAt: new Date() } });
    expect(syncIssueForTask).not.toHaveBeenCalled();
    await updateTask({ taskId: "t1", actorId: "u1", patch: { title: "x" } });
    expect(syncIssueForTask).toHaveBeenCalledWith("t1");
  });
});

describe("deleteTask", () => {
  it("404s a missing task", async () => {
    db.task.findUnique.mockResolvedValue(null);
    await expect(deleteTask({ taskId: "t1", actorId: "u1" })).rejects.toMatchObject({ status: 404 });
  });

  it("deletes and audits with the request", async () => {
    db.task.findUnique.mockResolvedValue({ id: "t1", title: "Ship", projectId: "p1" });
    const request = new Request("http://localhost/x");
    expect(await deleteTask({ taskId: "t1", actorId: "u1", request })).toEqual({ title: "Ship", projectId: "p1" });
    expect(logAuditEvent).toHaveBeenCalledWith({
      action: "task.delete",
      userId: "u1",
      targetId: "t1",
      metadata: { title: "Ship", projectId: "p1" },
      request,
    });
  });
});

describe("updateTask sprint and deadline", () => {
  const written = () => tx.task.update.mock.calls[0]![0].data;
  beforeEach(() => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(sprintContext());
  });

  it("marks a hand-set deadline as not default and leaves the sprint alone", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dueAt: new Date(ms("2026-10-20")) } });
    expect(written()).toMatchObject({ dueAt: new Date(ms("2026-10-20")), dueAtDefault: false });
    expect(written()).not.toHaveProperty("sprintStartsOn");
  });

  it("keeps a deadline flagged as the sprint default as default", async () => {
    await updateTask({
      taskId: "t1",
      actorId: "u1",
      patch: { dueAt: new Date(ms("2026-10-18")), dueAtDefault: true },
    });
    expect(written()).toMatchObject({ dueAt: new Date(ms("2026-10-18")), dueAtDefault: true });
  });

  it("never marks a cleared deadline as default from the flag alone", async () => {
    db.task.findUnique.mockResolvedValue(baseTask({ status: "Backlog" }));
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dueAt: null, dueAtDefault: true } });
    expect(written()).toMatchObject({ dueAt: null, dueAtDefault: false });
  });

  it("plans an unplanned non-Backlog task in the sprint of its new deadline", async () => {
    db.task.findUnique.mockResolvedValue(baseTask({ sprintStartsOn: null }));
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dueAt: new Date(ms("2026-10-20")) } });
    expect(written().sprintStartsOn).toEqual(new Date(ms("2026-10-19")));
  });

  it("moves a task to another sprint and recomputes a default deadline", async () => {
    db.task.findUnique.mockResolvedValue(baseTask({ dueAtDefault: true }));
    await updateTask({ taskId: "t1", actorId: "u1", patch: { sprintStartsOn: new Date(ms("2026-10-14")) } });
    expect(written()).toMatchObject({
      sprintStartsOn: new Date(ms("2026-10-12")),
      dueAt: new Date(ms("2026-10-18")),
    });
  });

  it("keeps a hand-picked deadline when the sprint changes", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { sprintStartsOn: new Date(ms("2026-10-12")) } });
    expect(written()).not.toHaveProperty("dueAt");
  });

  it("refills the default deadline when it is cleared on a planned task with tracking on", async () => {
    vi.mocked(isProductTrackingOn).mockResolvedValue(true);
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dueAt: null } });
    expect(written()).toMatchObject({ dueAt: new Date(ms("2026-10-11")), dueAtDefault: true });
  });

  it("clears the deadline when tracking is off, and for Backlog tasks", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dueAt: null } });
    expect(written()).toMatchObject({ dueAt: null, dueAtDefault: false });
    tx.task.update.mockClear();
    vi.mocked(isProductTrackingOn).mockResolvedValue(true);
    db.task.findUnique.mockResolvedValue(baseTask({ status: "Backlog", sprintStartsOn: null }));
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dueAt: null } });
    expect(written()).toMatchObject({ dueAt: null, dueAtDefault: false });
  });

  it("validates an offering and rejects an unknown one without writing", async () => {
    db.educationOffering.findUnique.mockResolvedValue(null);
    await expect(
      updateTask({ taskId: "t1", actorId: "u1", patch: { offeringId: "nope" } }),
    ).rejects.toMatchObject({ status: 400, message: "Offering not found" });
    expect(tx.task.update).not.toHaveBeenCalled();
    db.educationOffering.findUnique.mockResolvedValue({ id: "o1" });
    await updateTask({ taskId: "t1", actorId: "u1", patch: { offeringId: "o1" } });
    expect(written()).toMatchObject({ offeringId: "o1" });
  });
});

describe("updateTask on the Education board", () => {
  const written = () => tx.task.update.mock.calls[0]![0].data;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-07T15:00:00Z"));
    db.project.findUnique.mockResolvedValue({ kind: "EducationBoard" });
    db.educationOffering.findUnique.mockResolvedValue({ id: "o1" });
    db.educationSession.findFirst.mockResolvedValue({ datetime: new Date("2026-10-15T22:00:00Z") });
    vi.mocked(isLinkableOffering).mockResolvedValue(true);
    vi.mocked(isProductTrackingOn).mockResolvedValue(true);
    db.task.findUnique.mockResolvedValue(baseTask({ sprintStartsOn: null, offeringId: null }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("rejects linking an offering that is archived or over", async () => {
    vi.mocked(isLinkableOffering).mockResolvedValue(false);
    await expect(
      updateTask({ taskId: "t1", actorId: "u1", patch: { offeringId: "old" } }),
    ).rejects.toMatchObject({ status: 400, message: "Choose a current or upcoming offering" });
    expect(tx.task.update).not.toHaveBeenCalled();
  });

  it("moves a default deadline to the new offering's next session", async () => {
    db.task.findUnique.mockResolvedValue(baseTask({ sprintStartsOn: null, dueAtDefault: true }));
    vi.mocked(loadBoardSprintContext).mockResolvedValue(null);
    await updateTask({ taskId: "t1", actorId: "u1", patch: { offeringId: "o1" } });
    expect(written()).toMatchObject({ offeringId: "o1", dueAt: new Date("2026-10-14T00:00:00Z"), dueAtDefault: true });
  });

  it("keeps a hand-picked deadline when the offering changes", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { offeringId: "o1" } });
    expect(written()).toMatchObject({ offeringId: "o1" });
    expect(written()).not.toHaveProperty("dueAt");
  });

  it("refills the default when the deadline is cleared", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dueAt: null } });
    expect(written()).toMatchObject({ dueAtDefault: true });
    expect(written().dueAt).toBeInstanceOf(Date);
  });

  it("does not refill for Backlog tasks", async () => {
    db.task.findUnique.mockResolvedValue(baseTask({ sprintStartsOn: null, status: "Backlog" }));
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dueAt: null } });
    expect(written()).toMatchObject({ dueAt: null, dueAtDefault: false });
  });
});

describe("updateTask on the alumni outreach board", () => {
  const user = (db as unknown as { user: { findUnique: Fn } }).user;
  const outreach = (over: Record<string, unknown> = {}) =>
    baseTask({ alumId: "a1", storyId: "r1", epicId: "e1", project: { kind: "AlumniOutreach" }, ...over });

  beforeEach(() => {
    db.task.findUnique.mockResolvedValue(outreach());
    user.findUnique = vi.fn().mockResolvedValue({ firstName: "Ada", lastName: "Lovelace", membershipStatus: "Alumni" });
    db.userStory.findUnique.mockResolvedValue({ title: "Speaker", epicId: "e2", epic: { projectId: "p1" } });
  });

  it("re-syncs the title when the role changes", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { storyId: "r2" } });
    expect(tx.task.update.mock.calls[0]![0].data).toMatchObject({ storyId: "r2", title: "Ada Lovelace · Speaker" });
  });

  it("re-syncs the title and stores the alum when the alum changes", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { alumId: "a2" } });
    expect(tx.task.update.mock.calls[0]![0].data).toMatchObject({ alumId: "a2", title: "Ada Lovelace · Speaker" });
  });

  it("rejects a user who is not an alum", async () => {
    user.findUnique.mockResolvedValue({ firstName: "Grace", lastName: "Hopper", membershipStatus: "Member" });
    await expect(updateTask({ taskId: "t1", actorId: "u1", patch: { alumId: "a2" } })).rejects.toMatchObject({ status: 400 });
    expect(tx.task.update).not.toHaveBeenCalled();
  });

  it("leaves the title alone for other edits and refuses an alum on another board", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { priority: "High" } });
    expect(tx.task.update.mock.calls[0]![0].data).not.toHaveProperty("title");
    db.task.findUnique.mockResolvedValue(baseTask({ project: { kind: "Standard" } }));
    await expect(updateTask({ taskId: "t1", actorId: "u1", patch: { alumId: "a2" } })).rejects.toMatchObject({ status: 400 });
  });
});
