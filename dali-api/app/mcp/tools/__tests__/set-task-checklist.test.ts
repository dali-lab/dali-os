import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/projects/lib/task-update.server", () => ({ updateTask: vi.fn().mockResolvedValue({ noop: false }) }));
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isProjectMember: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { updateTask } from "~/projects/lib/task-update.server";
import { isCore, isProjectMember } from "~/lib/roles";
import {
  runSetTaskChecklist,
} from "~/mcp/tools/set-task-checklist";

const mockPrisma = prisma as unknown as {
  task: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
};

beforeEach(() => vi.clearAllMocks());

describe("set_task_checklist", () => {
  it("allows assignee, normalizes items, returns count", async () => {
    mockPrisma.task.findUnique.mockResolvedValue({
      id: "t1",
      assignees: [{ userId: "u1" }],
    });
    mockPrisma.task.update.mockResolvedValue({});
    const out = await runSetTaskChecklist("u1", {
      taskId: "t1",
      items: [{ text: "  do thing  ", done: true }, { text: "next" }],
    });
    expect(out).toMatchObject({ ok: true, count: 2 });
    expect(updateTask).toHaveBeenCalledWith({
      taskId: "t1",
      actorId: "u1",
      patch: { checklist: [{ text: "do thing", done: true }, { text: "next", done: false }] },
    });
    expect(mockPrisma.task.update).not.toHaveBeenCalled();
  });

  it("forbids a non-assignee who can't edit the project", async () => {
    mockPrisma.task.findUnique.mockResolvedValue({
      id: "t1",
      projectId: "p1",
      assignees: [{ userId: "other" }],
    });
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(
      runSetTaskChecklist("u1", { taskId: "t1", items: [] }),
    ).rejects.toMatchObject({ status: 403 });
    expect(updateTask).not.toHaveBeenCalled();
  });

  it("allows a non-assignee project member (web parity)", async () => {
    mockPrisma.task.findUnique.mockResolvedValue({
      id: "t1",
      projectId: "p1",
      assignees: [{ userId: "other" }],
    });
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.task.update.mockResolvedValue({});
    const out = await runSetTaskChecklist("u1", {
      taskId: "t1",
      items: [{ text: "a" }],
    });
    expect(out).toMatchObject({ ok: true, count: 1 });
    expect(isProjectMember).toHaveBeenCalledWith("u1", "p1");
  });
});
