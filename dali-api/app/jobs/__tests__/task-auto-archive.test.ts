import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { runTaskAutoArchive, archiveIdleTasks } from "~/jobs/task-auto-archive.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const NOW = new Date("2026-07-20T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.taskStatusChange = { groupBy: vi.fn().mockResolvedValue([]) };
  mockPrisma.task.findMany.mockResolvedValue([]);
  mockPrisma.task.updateMany.mockResolvedValue({ count: 0 });
});

describe("runTaskAutoArchive", () => {
  it("archives Done tasks by completedAt, not updatedAt", async () => {
    mockPrisma.task.updateMany.mockResolvedValue({ count: 3 });

    const result = await runTaskAutoArchive({ now: NOW, lastSuccessAt: null, settings: { archiveAfterDays: 7 } });

    expect(result.items).toBe(3);
    const arg = mockPrisma.task.updateMany.mock.calls[0][0];
    expect(arg.where.archivedAt).toBeNull();
    expect(arg.where.status).toBe("Done");
    expect(arg.where.updatedAt).toBeUndefined();
    expect(NOW.getTime() - (arg.where.completedAt.lt as Date).getTime()).toBe(7 * DAY);
    expect(arg.data).toEqual({ archivedAt: NOW });
  });

  it("honors a custom threshold", async () => {
    await runTaskAutoArchive({ now: NOW, lastSuccessAt: null, settings: { archiveAfterDays: 30 } });
    const arg = mockPrisma.task.updateMany.mock.calls[0][0];
    expect(NOW.getTime() - (arg.where.completedAt.lt as Date).getTime()).toBe(30 * DAY);
  });

  it("reports nothing archived without a note", async () => {
    const result = await runTaskAutoArchive({ now: NOW, lastSuccessAt: null, settings: { archiveAfterDays: 7 } });
    expect(result.items).toBe(0);
    expect(result.note).toBeUndefined();
  });
});

describe("archiveIdleTasks", () => {
  it("scopes to a project when projectId is set", async () => {
    mockPrisma.task.updateMany.mockResolvedValue({ count: 1 });
    const count = await archiveIdleTasks({ now: NOW, archiveAfterDays: 7, projectId: "proj-1" });
    expect(count).toBe(1);
    expect(mockPrisma.task.updateMany.mock.calls[0][0].where.projectId).toBe("proj-1");
    expect(mockPrisma.task.findMany.mock.calls[0][0].where.projectId).toBe("proj-1");
  });

  it("ages Cancelled and completedAt-less tasks from their last status change", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      { id: "old", updatedAt: new Date(NOW.getTime() - 1 * DAY) },
      { id: "recent", updatedAt: new Date(NOW.getTime() - 30 * DAY) },
      { id: "noChange", updatedAt: new Date(NOW.getTime() - 20 * DAY) },
      { id: "noChangeFresh", updatedAt: new Date(NOW.getTime() - 1 * DAY) },
    ]);
    mockPrisma.taskStatusChange.groupBy.mockResolvedValue([
      { taskId: "old", _max: { changedAt: new Date(NOW.getTime() - 10 * DAY) } },
      { taskId: "recent", _max: { changedAt: new Date(NOW.getTime() - 2 * DAY) } },
    ]);
    mockPrisma.task.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 2 });

    const count = await archiveIdleTasks({ now: NOW, archiveAfterDays: 7 });

    expect(count).toBe(2);
    const fallback = mockPrisma.task.updateMany.mock.calls[1][0];
    expect(fallback.where.id.in).toEqual(["old", "noChange"]);
    expect(fallback.where.archivedAt).toBeNull();
  });

  it("does not run the fallback update when nothing is old enough", async () => {
    mockPrisma.task.findMany.mockResolvedValue([{ id: "a", updatedAt: new Date(NOW.getTime() - DAY) }]);
    await archiveIdleTasks({ now: NOW, archiveAfterDays: 7 });
    expect(mockPrisma.task.updateMany).toHaveBeenCalledTimes(1);
  });

  it("pages the fallback scan with a cursor and stops when a page is short", async () => {
    const page = Array.from({ length: 500 }, (_, i) => ({ id: `t${i}`, updatedAt: NOW }));
    mockPrisma.task.findMany.mockResolvedValueOnce(page).mockResolvedValueOnce([]);
    await archiveIdleTasks({ now: NOW, archiveAfterDays: 7 });
    expect(mockPrisma.task.findMany).toHaveBeenCalledTimes(2);
    expect(mockPrisma.task.findMany.mock.calls[1][0].cursor).toEqual({ id: "t499" });
  });
});
