import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/projects/lib/task-archive.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/task-archive.server")>()),
  archiveTasks: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { SYSTEM } from "~/lib/events/emit.server";
import { ARCHIVE_TASKS_MAX, archiveTasks } from "~/projects/lib/task-archive.server";
import {
  runTaskAutoArchive,
  archiveIdleTasks,
  archiveOutreachAfterInitiativeEnd,
  initiativeEndsAt,
} from "~/jobs/task-auto-archive.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const NOW = new Date("2026-07-20T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.taskStatusChange.groupBy.mockResolvedValue([]);
  mockPrisma.task.findMany.mockResolvedValue([]);
  vi.mocked(archiveTasks).mockResolvedValue(0);
});

describe("runTaskAutoArchive", () => {
  it("archives Done tasks by completedAt, not updatedAt", async () => {
    vi.mocked(archiveTasks).mockResolvedValueOnce(3);

    const result = await runTaskAutoArchive({ now: NOW, lastSuccessAt: null, settings: { archiveAfterDays: 7 } });

    expect(result.items).toBe(3);
    const arg = vi.mocked(archiveTasks).mock.calls[0]![0];
    expect(arg.where.status).toBe("Done");
    expect(arg.where.updatedAt).toBeUndefined();
    expect(NOW.getTime() - (arg.where.completedAt as { lt: Date }).lt.getTime()).toBe(7 * DAY);
    expect(arg.now).toBe(NOW);
    expect(arg.actor).toBe(SYSTEM);
  });

  it("honors a custom threshold", async () => {
    await runTaskAutoArchive({ now: NOW, lastSuccessAt: null, settings: { archiveAfterDays: 30 } });
    const arg = vi.mocked(archiveTasks).mock.calls[0]![0];
    expect(NOW.getTime() - (arg.where.completedAt as { lt: Date }).lt.getTime()).toBe(30 * DAY);
  });

  it("reports nothing archived without a note", async () => {
    const result = await runTaskAutoArchive({ now: NOW, lastSuccessAt: null, settings: { archiveAfterDays: 7 } });
    expect(result.items).toBe(0);
    expect(result.note).toBeUndefined();
  });

  it("says so when a sweep hit its per-run limit", async () => {
    vi.mocked(archiveTasks).mockResolvedValueOnce(ARCHIVE_TASKS_MAX);
    const result = await runTaskAutoArchive({ now: NOW, lastSuccessAt: null, settings: { archiveAfterDays: 7 } });
    expect(result.items).toBe(ARCHIVE_TASKS_MAX);
    expect(result.note).toBe(`Archived ${ARCHIVE_TASKS_MAX} Done/Cancelled task(s) idle >7d; hit the per-run limit, the rest goes next run`);
  });
});

describe("archiveIdleTasks", () => {
  it("scopes to a project when projectId is set", async () => {
    vi.mocked(archiveTasks).mockResolvedValueOnce(1);
    const out = await archiveIdleTasks({ now: NOW, archiveAfterDays: 7, projectId: "proj-1" });
    expect(out).toEqual({ archived: 1, capped: false });
    expect(vi.mocked(archiveTasks).mock.calls[0]![0].where.projectId).toBe("proj-1");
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
    vi.mocked(archiveTasks).mockResolvedValueOnce(0).mockResolvedValueOnce(2);

    const out = await archiveIdleTasks({ now: NOW, archiveAfterDays: 7 });

    expect(out.archived).toBe(2);
    const fallback = vi.mocked(archiveTasks).mock.calls[1]![0];
    expect(fallback.where).toEqual({ id: { in: ["old", "noChange"] } });
    expect(fallback.actor).toBe(SYSTEM);
  });

  it("does not run the fallback update when nothing is old enough", async () => {
    mockPrisma.task.findMany.mockResolvedValue([{ id: "a", updatedAt: new Date(NOW.getTime() - DAY) }]);
    await archiveIdleTasks({ now: NOW, archiveAfterDays: 7 });
    expect(archiveTasks).toHaveBeenCalledTimes(1);
  });

  it("pages the fallback scan past the last id seen, even if it was archived, and stops when a page is short", async () => {
    const page = Array.from({ length: 500 }, (_, i) => ({ id: `t${i}`, updatedAt: NOW }));
    mockPrisma.task.findMany.mockResolvedValueOnce(page).mockResolvedValueOnce([]);
    await archiveIdleTasks({ now: NOW, archiveAfterDays: 7 });
    expect(mockPrisma.task.findMany).toHaveBeenCalledTimes(2);
    expect(mockPrisma.task.findMany.mock.calls[1][0].where.id).toEqual({ gt: "t499" });
    expect(mockPrisma.task.findMany.mock.calls[1][0]).not.toHaveProperty("cursor");
  });

  it("reports a cap when the fallback scan runs out of pages", async () => {
    const page = Array.from({ length: 500 }, (_, i) => ({ id: `t${i}`, updatedAt: NOW }));
    mockPrisma.task.findMany.mockResolvedValue(page);
    const out = await archiveIdleTasks({ now: NOW, archiveAfterDays: 7 });
    expect(mockPrisma.task.findMany).toHaveBeenCalledTimes(20);
    expect(out.capped).toBe(true);
  });

  it("reports a cap when the Done sweep archived its per-run maximum", async () => {
    vi.mocked(archiveTasks).mockResolvedValueOnce(ARCHIVE_TASKS_MAX);
    expect(await archiveIdleTasks({ now: NOW, archiveAfterDays: 7 })).toEqual({ archived: ARCHIVE_TASKS_MAX, capped: true });
  });
});

describe("alumni outreach exclusion", () => {
  it("keeps the idle sweep off the outreach board in both queries", async () => {
    await archiveIdleTasks({ now: NOW, archiveAfterDays: 7 });
    const excluded = { kind: { not: "AlumniOutreach" } };
    expect(vi.mocked(archiveTasks).mock.calls[0]![0].where.project).toEqual(excluded);
    expect(mockPrisma.task.findMany.mock.calls[0][0].where.project).toEqual(excluded);
  });
});

describe("initiativeEndsAt", () => {
  const day = (d: string) => new Date(`${d}T00:00:00Z`);

  it("prefers the initiative's own end, then the linked event, then the linked meeting", () => {
    const epic = {
      endsAt: day("2026-12-01"),
      communityEvent: { endsAt: day("2026-12-05") },
      scheduledMeeting: { selectedAt: day("2026-12-09") },
    };
    expect(initiativeEndsAt(epic)).toEqual(day("2026-12-01"));
    expect(initiativeEndsAt({ ...epic, endsAt: null })).toEqual(day("2026-12-05"));
    expect(initiativeEndsAt({ ...epic, endsAt: null, communityEvent: null })).toEqual(day("2026-12-09"));
  });

  it("is null with no end date and no link", () => {
    expect(initiativeEndsAt({ endsAt: null, communityEvent: null, scheduledMeeting: { selectedAt: null } })).toBeNull();
    expect(initiativeEndsAt(null)).toBeNull();
  });
});

describe("archiveOutreachAfterInitiativeEnd", () => {
  const ended = (daysAgo: number) => ({ endsAt: new Date(NOW.getTime() - daysAgo * DAY), communityEvent: null, scheduledMeeting: null });

  it("archives terminal cards only once the initiative ended more than 14 days ago", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      { id: "old", epic: ended(15) },
      { id: "edge", epic: ended(14) },
      { id: "recent", epic: ended(13) },
      { id: "open-ended", epic: { endsAt: null, communityEvent: null, scheduledMeeting: null } },
    ]);
    vi.mocked(archiveTasks).mockResolvedValue(1);
    expect(await archiveOutreachAfterInitiativeEnd(NOW)).toEqual({ archived: 1, capped: false });
    expect(archiveTasks).toHaveBeenCalledWith({ where: { id: { in: ["old"] } }, now: NOW, actor: SYSTEM });
  });

  it("only looks at terminal, unarchived cards on the outreach board", async () => {
    await archiveOutreachAfterInitiativeEnd(NOW);
    expect(mockPrisma.task.findMany.mock.calls[0][0].where).toMatchObject({
      archivedAt: null,
      status: { in: ["Done", "Cancelled"] },
      project: { kind: "AlumniOutreach" },
    });
  });

  it("writes nothing when no card qualifies", async () => {
    expect(await archiveOutreachAfterInitiativeEnd(NOW)).toEqual({ archived: 0, capped: false });
    expect(archiveTasks).not.toHaveBeenCalled();
  });

  it("pages past the first 500 cards so later ones are not starved", async () => {
    const fresh = Array.from({ length: 500 }, (_, i) => ({ id: `c${String(i).padStart(3, "0")}`, epic: ended(1) }));
    mockPrisma.task.findMany.mockResolvedValueOnce(fresh).mockResolvedValueOnce([{ id: "late", epic: ended(30) }]);
    vi.mocked(archiveTasks).mockResolvedValue(1);
    expect(await archiveOutreachAfterInitiativeEnd(NOW)).toEqual({ archived: 1, capped: false });
    expect(mockPrisma.task.findMany.mock.calls[1][0].where.id).toEqual({ gt: "c499" });
    expect(mockPrisma.task.findMany.mock.calls[1][0]).not.toHaveProperty("cursor");
    expect(archiveTasks).toHaveBeenCalledExactlyOnceWith({ where: { id: { in: ["late"] } }, now: NOW, actor: SYSTEM });
  });

  it("reports a cap when the scan runs out of pages", async () => {
    const full = Array.from({ length: 500 }, (_, i) => ({ id: `c${i}`, epic: ended(1) }));
    mockPrisma.task.findMany.mockResolvedValue(full);
    expect(await archiveOutreachAfterInitiativeEnd(NOW)).toEqual({ archived: 0, capped: true });
    expect(mockPrisma.task.findMany).toHaveBeenCalledTimes(20);
  });

  it("runs as part of the job and counts toward its total", async () => {
    mockPrisma.task.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "old", epic: ended(30) }]);
    vi.mocked(archiveTasks).mockResolvedValue(2);
    const result = await runTaskAutoArchive({ now: NOW, lastSuccessAt: null, settings: { archiveAfterDays: 7 } });
    expect(result.items).toBe(4);
  });
});
