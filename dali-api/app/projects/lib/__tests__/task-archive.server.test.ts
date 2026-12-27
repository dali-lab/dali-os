import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emitMany, memberActor, SYSTEM } from "~/lib/events/emit.server";
import { ARCHIVE_TASKS_MAX, archiveTasks, archiveTerminalTasks } from "~/projects/lib/task-archive.server";

const db = prisma as unknown as {
  $transaction: ReturnType<typeof vi.fn>;
  task: { findMany: ReturnType<typeof vi.fn>; updateMany: ReturnType<typeof vi.fn> };
};

const NOW = new Date("2026-07-20T12:00:00Z");
const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `t${from + i}`, projectId: "p1" }));

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.task.findMany.mockResolvedValue([]);
  db.task.updateMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => ({
    count: where.id.in.length,
  }));
});

describe("archiveTasks", () => {
  it("archives the selected ids and emits one task.archived per task", async () => {
    db.task.findMany.mockResolvedValueOnce(rows(2));
    const request = new Request("http://x");
    const count = await archiveTasks({ where: { projectId: "p1" }, now: NOW, actor: memberActor("u1"), request });
    expect(count).toBe(2);
    expect(db.task.findMany.mock.calls[0]![0].where).toEqual({ AND: [{ projectId: "p1" }, { archivedAt: null }] });
    expect(db.task.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["t0", "t1"] }, archivedAt: null },
      data: { archivedAt: NOW },
    });
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(db, [
      { type: "task.archived", entityId: "t0", actor: { kind: "member", userId: "u1" }, data: { projectId: "p1" }, request },
      { type: "task.archived", entityId: "t1", actor: { kind: "member", userId: "u1" }, data: { projectId: "p1" }, request },
    ]);
  });

  it("writes and emits nothing when no task matches", async () => {
    expect(await archiveTasks({ where: {}, now: NOW, actor: SYSTEM })).toBe(0);
    expect(db.task.updateMany).not.toHaveBeenCalled();
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("works in batches of 200, each in its own transaction", async () => {
    db.task.findMany.mockResolvedValueOnce(rows(200)).mockResolvedValueOnce(rows(5, 200));
    expect(await archiveTasks({ where: {}, now: NOW, actor: SYSTEM })).toBe(205);
    expect(db.$transaction).toHaveBeenCalledTimes(2);
    expect(db.task.findMany.mock.calls[0]![0].take).toBe(200);
    expect(emitMany).toHaveBeenCalledTimes(2);
  });

  it("stops at ARCHIVE_TASKS_MAX in one call", async () => {
    db.task.findMany.mockResolvedValue(rows(200));
    expect(await archiveTasks({ where: {}, now: NOW, actor: SYSTEM })).toBe(ARCHIVE_TASKS_MAX);
    expect(db.$transaction).toHaveBeenCalledTimes(ARCHIVE_TASKS_MAX / 200);
  });

  it("emits nothing when the update throws", async () => {
    db.task.findMany.mockResolvedValueOnce(rows(1));
    db.task.updateMany.mockRejectedValueOnce(new Error("db down"));
    await expect(archiveTasks({ where: {}, now: NOW, actor: SYSTEM })).rejects.toThrow("db down");
    expect(emitMany).not.toHaveBeenCalled();
  });
});

describe("archiveTerminalTasks", () => {
  it("archives Done and Cancelled on the project with no idle cutoff, skipping outreach boards", async () => {
    db.task.findMany.mockResolvedValueOnce(rows(1));
    const count = await archiveTerminalTasks({ now: NOW, projectId: "proj-1", actor: memberActor("u1") });
    expect(count).toBe(1);
    expect(db.task.findMany.mock.calls[0]![0].where.AND[0]).toEqual({
      projectId: "proj-1",
      project: { kind: { not: "AlumniOutreach" } },
      status: { in: ["Done", "Cancelled"] },
    });
  });
});
