import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    project: { findUnique: vi.fn() },
    task: { findUnique: vi.fn(), update: vi.fn() },
    projectFile: { findUnique: vi.fn() },
    taskFileLink: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isProjectMember: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { emit } from "~/lib/events/emit.server";
import { runManageTaskFiles } from "~/mcp/tools/projects-extra/manage-task-files";

const mockPrisma = prisma as unknown as {
  task: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  projectFile: { findUnique: ReturnType<typeof vi.fn> };
  taskFileLink: {
    deleteMany: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  (prisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction.mockImplementation(
    (fn: (tx: unknown) => unknown) => fn(prisma),
  );
});

describe("task file link and unlink", () => {
  it("throws McpNotFoundError for unknown task", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.task.findUnique.mockResolvedValue(null);
    await expect(
      runManageTaskFiles("u1", { action: "link", taskId: "t-nope", fileId: "f1" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("throws McpForbiddenError for non-member", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });
    await expect(
      runManageTaskFiles("u1", { action: "link", taskId: "t1", fileId: "f1" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("unlinks a file (does not delete the file)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });
    mockPrisma.taskFileLink.deleteMany.mockResolvedValue({ count: 1 });
    const out = await runManageTaskFiles("u1", { action: "unlink", taskId: "t1", fileId: "f1" });
    expect(out).toMatchObject({ ok: true });
    expect(mockPrisma.taskFileLink.deleteMany).toHaveBeenCalledWith({
      where: { taskId: "t1", fileId: "f1" },
    });
    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { activityAt: expect.any(Date) },
    });
    expect(emit).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        type: "task.file.unlinked",
        entityId: "t1",
        actor: { kind: "member", userId: "u1" },
        data: { projectId: "p1", fileId: "f1" },
      }),
    );
  });

  it("does not bump activityAt when unlinking a file that was not linked", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });
    mockPrisma.taskFileLink.deleteMany.mockResolvedValue({ count: 0 });
    await runManageTaskFiles("u1", { action: "unlink", taskId: "t1", fileId: "f1" });
    expect(mockPrisma.task.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("links a file and returns metadata", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });
    mockPrisma.projectFile.findUnique.mockResolvedValue({
      id: "f1",
      title: "My File",
      projectId: "p1",
      archivedAt: null,
      _count: { versions: 3 },
    });
    mockPrisma.taskFileLink.createMany.mockResolvedValue({ count: 1 });
    const out = await runManageTaskFiles("u1", { action: "link", taskId: "t1", fileId: "f1" });
    expect(out).toMatchObject({ ok: true, id: "f1", title: "My File", versionCount: 3 });
    expect(emit).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        type: "task.file.linked",
        actor: { kind: "member", userId: "u1" },
        data: { projectId: "p1", fileId: "f1" },
      }),
    );
    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { activityAt: expect.any(Date) },
    });
  });

  it("rejects linking a file from a different project", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });
    mockPrisma.projectFile.findUnique.mockResolvedValue({
      id: "f1",
      title: "Other",
      projectId: "p2",
      archivedAt: null,
      _count: { versions: 1 },
    });
    await expect(
      runManageTaskFiles("u1", { action: "link", taskId: "t1", fileId: "f1" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("rejects linking an archived file", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });
    mockPrisma.projectFile.findUnique.mockResolvedValue({
      id: "f1",
      title: "Old",
      projectId: "p1",
      archivedAt: new Date(),
      _count: { versions: 1 },
    });
    await expect(
      runManageTaskFiles("u1", { action: "link", taskId: "t1", fileId: "f1" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});
