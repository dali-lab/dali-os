import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/github", () => ({ githubAppClient: vi.fn(), parseRepo: vi.fn(), isNotFound: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { linkTaskFile, unlinkTaskFile, TaskFileError } from "../task-files.server";
import { unlinkTaskFromGithub } from "../github-task-sync";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  $transaction: Fn;
  task: { findUnique: Fn; update: Fn };
  projectFile: { findUnique: Fn };
  taskFileLink: { createMany: Fn; deleteMany: Fn };
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.task.update.mockResolvedValue({});
});

describe("task file links", () => {
  const file = { id: "f1", title: "Spec", projectId: "p1", archivedAt: null, _count: { versions: 2 } };

  beforeEach(() => {
    db.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });
    db.projectFile.findUnique.mockResolvedValue(file);
  });

  it("bumps activityAt when a link is created", async () => {
    db.taskFileLink.createMany.mockResolvedValue({ count: 1 });
    const out = await linkTaskFile({ taskId: "t1", fileId: "f1", actorId: "u1" });
    expect(out).toEqual({ linked: true, file: { id: "f1", title: "Spec", versionCount: 2 } });
    expect(db.task.update).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "task.file.linked",
      entityId: "t1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", fileId: "f1" },
      request: undefined,
    });
  });

  it("does not bump or emit when the file was already linked", async () => {
    db.taskFileLink.createMany.mockResolvedValue({ count: 0 });
    expect((await linkTaskFile({ taskId: "t1", fileId: "f1", actorId: "u1" })).linked).toBe(false);
    expect(db.task.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the link write throws", async () => {
    db.taskFileLink.createMany.mockRejectedValueOnce(new Error("db down"));
    await expect(linkTaskFile({ taskId: "t1", fileId: "f1", actorId: "u1" })).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction", async () => {
    const tx = { taskFileLink: { createMany: vi.fn().mockResolvedValue({ count: 1 }) }, task: { update: vi.fn() } };
    await linkTaskFile({ taskId: "t1", fileId: "f1", actorId: "u1" }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "task.file.linked" }));
  });

  it.each([
    ["archived", { ...file, archivedAt: new Date() }],
    ["from another project", { ...file, projectId: "p2" }],
    ["missing", null],
  ])("404s a file that is %s", async (_n, row) => {
    db.projectFile.findUnique.mockResolvedValue(row);
    await expect(linkTaskFile({ taskId: "t1", fileId: "f1", actorId: "u1" })).rejects.toBeInstanceOf(TaskFileError);
    expect(db.taskFileLink.createMany).not.toHaveBeenCalled();
  });

  it("bumps on unlink only when a row was removed", async () => {
    db.taskFileLink.deleteMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await unlinkTaskFile({ taskId: "t1", fileId: "f1", actorId: "u1" })).toEqual({ unlinked: true });
    expect(await unlinkTaskFile({ taskId: "t1", fileId: "f1", actorId: "u1" })).toEqual({ unlinked: false });
    expect(db.task.update).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "task.file.unlinked",
      entityId: "t1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", fileId: "f1" },
      request: undefined,
    });
  });
});

describe("unlinkTaskFromGithub", () => {
  it("is a no-op for an unlinked task", async () => {
    db.task.findUnique.mockResolvedValue({ githubIssueNumber: null, githubRepo: null });
    expect(await unlinkTaskFromGithub("t1")).toEqual({ noop: true });
    expect(db.task.update).not.toHaveBeenCalled();
  });

  it("clears the mirror fields, bumps activityAt and returns the previous link", async () => {
    db.task.findUnique.mockResolvedValue({ githubIssueNumber: 42, githubRepo: "dali/alpha" });
    expect(await unlinkTaskFromGithub("t1")).toEqual({
      noop: false,
      previousRepo: "dali/alpha",
      previousIssueNumber: 42,
    });
    expect(db.task.update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { githubRepo: null, githubIssueNumber: null, githubIssueUrl: null, activityAt: expect.any(Date) },
    });
  });
});
