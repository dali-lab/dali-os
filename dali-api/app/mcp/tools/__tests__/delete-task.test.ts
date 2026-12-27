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

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { runDeleteTask, DeleteTaskError } from "~/mcp/tools/delete-task";

const mockPrisma = prisma as unknown as {
  task: { findUnique: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

beforeEach(() => vi.clearAllMocks());

describe("delete_task", () => {
  it("rejects callers without project edit access", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });
    await expect(runDeleteTask("u1", { taskId: "t1" })).rejects.toMatchObject({ status: 403 });
  });

  it("404s on missing task", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue(null);
    await expect(runDeleteTask("u1", { taskId: "x" })).rejects.toBeInstanceOf(DeleteTaskError);
  });

  it("deletes when caller can edit and task exists", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });
    mockPrisma.$transaction.mockResolvedValue([]);
    const out = await runDeleteTask("u1", { taskId: "t1" });
    expect(out).toEqual({ ok: true, taskId: "t1" });
  });

  it("emits task.deleted with the request and the title for the audit row", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.task.findUnique.mockResolvedValue({ id: "t1", title: "Ship it", projectId: "p1" });
    mockPrisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(mockPrisma));
    const request = new Request("http://localhost/mcp");
    await runDeleteTask("u1", { taskId: "t1" }, { request });
    expect(emit).toHaveBeenCalledWith(
      mockPrisma,
      expect.objectContaining({
        type: "task.deleted",
        entityId: "t1",
        actor: { kind: "member", userId: "u1" },
        data: { projectId: "p1" },
        auditMetadata: { title: "Ship it" },
        request,
      }),
    );
  });
});
