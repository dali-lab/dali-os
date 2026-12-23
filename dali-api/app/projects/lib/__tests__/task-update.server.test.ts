import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../github-task-sync", () => ({ syncIssueForTask: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../education-board.server", () => ({ isLinkableOffering: vi.fn().mockResolvedValue(true) }));
vi.mock("../project-team.server", async (orig) => ({
  ...(await orig<typeof import("../project-team.server")>()),
  offTeamUserIds: vi.fn(async (_projectId: string, ids: readonly string[]) => ids.filter((id) => id.startsWith("off"))),
}));
vi.mock("../task-notifications.server", () => ({ notifyTaskAssigned: vi.fn().mockResolvedValue(undefined) }));

vi.mock("../task-sprint.server", async (orig) => ({
  ...(await orig<typeof import("../task-sprint.server")>()),
  loadBoardSprintContext: vi.fn().mockResolvedValue(null),
}));

import { prisma, Prisma } from "~/lib/db.server";
import { loadBoardSprintContext } from "../task-sprint.server";
import { ms, sprintContext } from "./helpers/sprint-context";
import { emit } from "~/lib/events/emit.server";
import { syncIssueForTask } from "../github-task-sync";
import { notifyTaskAssigned } from "../task-notifications.server";
import { isLinkableOffering } from "../education-board.server";
import { deleteTask, TaskUpdateError, updateTask } from "../task-update.server";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  $transaction: Fn;
  task: { findUnique: Fn; count: Fn };
  userStory: { findUnique: Fn };
  epic: { findUnique: Fn };
  educationOffering: { findUnique: Fn };
  educationSession: { findFirst: Fn };
  project: { findUnique: Fn };
};

const tx = {
  task: { update: vi.fn(), delete: vi.fn() },
  taskComment: { deleteMany: vi.fn() },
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

  it("rejects an archived epic as a new parent", async () => {
    db.epic.findUnique.mockResolvedValue({ projectId: "p1", archivedAt: new Date() });
    await expect(updateTask({ taskId: "t1", actorId: "u1", patch: { epicId: "e1" } })).rejects.toMatchObject({
      status: 400,
      message: "Epic is archived",
    });
  });

  it.each([
    ["an archived story", { archivedAt: new Date(), epic: { projectId: "p1", archivedAt: null } }],
    ["a story under an archived epic", { archivedAt: null, epic: { projectId: "p1", archivedAt: new Date() } }],
  ])("rejects %s as a new parent", async (_label, story) => {
    db.userStory.findUnique.mockResolvedValue({ epicId: "e", ...story });
    await expect(updateTask({ taskId: "t1", actorId: "u1", patch: { storyId: "s1" } })).rejects.toMatchObject({
      status: 400,
      message: "Story is archived",
    });
  });

  it("keeps editing a task that already sits under an archived story", async () => {
    db.task.findUnique.mockResolvedValue(baseTask({ epicId: "e", storyId: "s1" }));
    db.userStory.findUnique.mockResolvedValue({ epicId: "e", archivedAt: new Date(), epic: { projectId: "p1", archivedAt: new Date() } });
    await updateTask({ taskId: "t1", actorId: "u1", patch: { storyId: "s1", title: "Renamed" } });
    expect(tx.task.update.mock.calls[0]![0].data).toMatchObject({ title: "Renamed" });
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

  it("lists dependsOn as a changed field on the task.updated event", async () => {
    db.task.count.mockResolvedValue(1);
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dependsOnTaskIds: ["a"] } });
    expect(vi.mocked(emit).mock.calls.at(-1)![1]).toMatchObject({ type: "task.updated", data: { fields: ["dependsOn"] } });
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

  it("deletes in one transaction and emits task.deleted with the title kept for audit", async () => {
    db.task.findUnique.mockResolvedValue({ id: "t1", title: "Ship", projectId: "p1" });
    const request = new Request("http://localhost/x");
    expect(await deleteTask({ taskId: "t1", actorId: "u1", request })).toEqual({ title: "Ship", projectId: "p1" });
    expect(tx.taskAssignee.deleteMany).toHaveBeenCalledWith({ where: { taskId: "t1" } });
    expect(tx.taskComment.deleteMany).toHaveBeenCalledWith({ where: { taskId: "t1" } });
    expect(tx.task.delete).toHaveBeenCalledWith({ where: { id: "t1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "task.deleted",
      entityId: "t1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1" },
      auditMetadata: { title: "Ship" },
      request,
    });
  });

  it("emits nothing when the delete throws", async () => {
    db.task.findUnique.mockResolvedValue({ id: "t1", title: "Ship", projectId: "p1" });
    tx.task.delete.mockRejectedValueOnce(new Error("fk"));
    await expect(deleteTask({ taskId: "t1", actorId: "u1" })).rejects.toThrow("fk");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction", async () => {
    db.task.findUnique.mockResolvedValue({ id: "t1", title: "Ship", projectId: "p1" });
    await deleteTask({ taskId: "t1", actorId: "u1" }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "task.deleted" }));
  });
});

describe("updateTask events", () => {
  const actor = { kind: "member", userId: "u1" };

  it("emits task.updated with the changed field names", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { title: "x", priority: "High" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "task.updated",
      entityId: "t1",
      actor,
      data: { projectId: "p1", fields: ["title", "priority"] },
      request: undefined,
    });
  });

  it("emits task.assignees.changed with the added and removed users, and no task.updated", async () => {
    tx.taskAssignee.findMany.mockResolvedValue([{ userId: "u2" }, { userId: "u4" }]);
    await updateTask({ taskId: "t1", actorId: "u1", patch: { assigneeUserIds: ["u2", "u3"] } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "task.assignees.changed",
      entityId: "t1",
      actor,
      data: { projectId: "p1", added: ["u3"], removed: ["u4"] },
      request: undefined,
    });
  });

  it("rejects an added assignee off the project team as a 400 without notifying", async () => {
    tx.taskAssignee.findMany.mockResolvedValue([{ userId: "u2" }]);
    const err = await updateTask({ taskId: "t1", actorId: "u1", patch: { assigneeUserIds: ["u2", "off1"] } }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(TaskUpdateError);
    expect(err).toMatchObject({ message: "Assignees must be on the project team.", status: 400 });
    expect(tx.taskAssignee.createMany).not.toHaveBeenCalled();
    expect(notifyTaskAssigned).not.toHaveBeenCalled();
  });

  it("keeps an assignee who has left the team while adding a teammate or removing others", async () => {
    tx.taskAssignee.findMany.mockResolvedValue([{ userId: "off-old" }, { userId: "u2" }]);
    await updateTask({ taskId: "t1", actorId: "u1", patch: { assigneeUserIds: ["off-old", "u3"] } });
    expect(tx.taskAssignee.createMany).toHaveBeenCalledWith({ data: [{ taskId: "t1", userId: "u3" }], skipDuplicates: true });
    expect(tx.taskAssignee.deleteMany).toHaveBeenCalledWith({ where: { taskId: "t1", userId: { in: ["u2"] } } });
  });

  it("does not emit assignees.changed when the set is unchanged", async () => {
    tx.taskAssignee.findMany.mockResolvedValue([{ userId: "u2" }]);
    await updateTask({ taskId: "t1", actorId: "u1", patch: { assigneeUserIds: ["u2"] } });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing and notifies no one for a no-op", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: {} });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing and skips side effects when the write throws", async () => {
    db.task.findUnique.mockResolvedValue(baseTask({ githubIssueNumber: 5 }));
    tx.task.update.mockRejectedValueOnce(new Error("db down"));
    await expect(
      updateTask({ taskId: "t1", actorId: "u1", patch: { title: "x", assigneeUserIds: ["u9"] } }),
    ).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
    expect(notifyTaskAssigned).not.toHaveBeenCalled();
    expect(syncIssueForTask).not.toHaveBeenCalled();
  });

  it("uses a passed transaction", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { title: "x" } }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "task.updated" }));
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

  it("refills the default deadline when it is cleared on a planned task, with no feature flag involved", async () => {
    await updateTask({ taskId: "t1", actorId: "u1", patch: { dueAt: null } });
    expect(written()).toMatchObject({ dueAt: new Date(ms("2026-10-11")), dueAtDefault: true });
  });

  it("clears the deadline for Backlog tasks", async () => {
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
