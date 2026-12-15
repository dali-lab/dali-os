import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isProjectMember: vi.fn() };
});
vi.mock("~/projects/lib/task-notifications.server", () => ({
  notifyTaskAssigned: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/projects/lib/github-task-sync", () => ({
  syncIssueForTask: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { syncIssueForTask } from "~/projects/lib/github-task-sync";
import {
  runUpdateTask,
  UpdateTaskError,
} from "~/mcp/tools/update-task";

const mockPrisma = prisma as unknown as {
  task: { findUnique: ReturnType<typeof vi.fn> };
  epic: { findUnique: ReturnType<typeof vi.fn> };
  userStory: { findUnique: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("update_task", () => {
  it("rejects callers without project edit access", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.task.findUnique.mockResolvedValue({
      id: "t1",
      projectId: "p1",
      githubIssueNumber: null,
      assignees: [],
    });
    await expect(
      runUpdateTask("u1", { taskId: "t1", title: "x" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("rejects when task is missing", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue(null);
    await expect(
      runUpdateTask("u1", { taskId: "nope", title: "x" }),
    ).rejects.toBeInstanceOf(UpdateTaskError);
  });

  it("rejects an empty title", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", githubIssueNumber: null, assignees: [] });
    await expect(
      runUpdateTask("u1", { taskId: "t1", title: "   " }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("clears assignees and triggers GH sync when linked", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", githubIssueNumber: 42, assignees: [] });
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) => {
      const cb = fn as (tx: typeof prisma) => Promise<unknown>;
      return cb({
        task: { update: vi.fn() },
        taskAssignee: { deleteMany: vi.fn(), createMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      } as unknown as typeof prisma);
    });
    const out = await runUpdateTask("u1", { taskId: "t1", assigneeUserIds: [] });
    expect(out).toMatchObject({ ok: true, taskId: "t1" });
    expect(syncIssueForTask).toHaveBeenCalledWith("t1");
  });

  it("returns noop when no fields change", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", githubIssueNumber: null, assignees: [] });
    const out = await runUpdateTask("u1", { taskId: "t1" });
    expect(out).toMatchObject({ noop: true });
  });

  it("links a story and pins the epic to the story's epic", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue({
      id: "t1",
      projectId: "p1",
      githubIssueNumber: null,
      epicId: null,
      storyId: null,
      assignees: [],
    });
    mockPrisma.userStory.findUnique.mockResolvedValue({
      epicId: "e-A",
      epic: { projectId: "p1" },
    });
    const update = vi.fn();
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) => {
      const cb = fn as (tx: typeof prisma) => Promise<unknown>;
      return cb({
        task: { update },
        taskAssignee: { deleteMany: vi.fn(), createMany: vi.fn() },
      } as unknown as typeof prisma);
    });
    // Story wins over a contradictory epic in the same call.
    await runUpdateTask("u1", { taskId: "t1", storyId: "s1", epicId: "e-ignored" });
    expect(update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { epicId: "e-A", storyId: "s1", activityAt: expect.any(Date) },
    });
  });

  it("drops an orphaned story when the epic moves out from under it", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue({
      id: "t1",
      projectId: "p1",
      githubIssueNumber: null,
      epicId: "e-A",
      storyId: "s1",
      assignees: [],
    });
    mockPrisma.userStory.findUnique.mockResolvedValue({
      epicId: "e-A",
      epic: { projectId: "p1" },
    });
    mockPrisma.epic.findUnique.mockResolvedValue({ projectId: "p1" });
    const update = vi.fn();
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) => {
      const cb = fn as (tx: typeof prisma) => Promise<unknown>;
      return cb({
        task: { update },
        taskAssignee: { deleteMany: vi.fn(), createMany: vi.fn() },
      } as unknown as typeof prisma);
    });
    await runUpdateTask("u1", { taskId: "t1", epicId: "e-B" });
    expect(update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { epicId: "e-B", storyId: null, activityAt: expect.any(Date) },
    });
  });

  it("rejects a story from another project", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue({
      id: "t1",
      projectId: "p1",
      githubIssueNumber: null,
      epicId: null,
      storyId: null,
      assignees: [],
    });
    mockPrisma.userStory.findUnique.mockResolvedValue({
      epicId: "e",
      epic: { projectId: "other" },
    });
    await expect(
      runUpdateTask("u1", { taskId: "t1", storyId: "s1" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("bumps activityAt on every write, like the web board", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1", githubIssueNumber: null, assignees: [] });
    const update = vi.fn();
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) => {
      const cb = fn as (tx: typeof prisma) => Promise<unknown>;
      return cb({
        task: { update },
        taskAssignee: { deleteMany: vi.fn(), createMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      } as unknown as typeof prisma);
    });
    await runUpdateTask("u1", { taskId: "t1", title: "New" });
    expect(update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { title: "New", activityAt: expect.any(Date) },
    });
  });
});
