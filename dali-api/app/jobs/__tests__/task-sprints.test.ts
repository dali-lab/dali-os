import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabledForEveryone: vi.fn().mockResolvedValue(false) }));
vi.mock("~/projects/lib/sprint-boundaries.server", () => ({ loadMeetingDates: vi.fn().mockResolvedValue([]) }));

import { prisma } from "~/lib/db.server";
import { emitMany } from "~/lib/events/emit.server";
import { isFeatureEnabledForEveryone } from "~/lib/feature-flags.server";
import { loadMeetingDates } from "~/projects/lib/sprint-boundaries.server";
import { withStandardProjectsOnly } from "~/lib/project-kind-filter";
import { runTaskSprints } from "~/jobs/task-sprints.server";

type Fn = ReturnType<typeof vi.fn>;
const mockPrisma = prisma as unknown as Record<string, Record<string, Fn>> & { $transaction: Fn };

const D = (m: number, d: number) => Date.UTC(2026, m - 1, d);
// Term Mon Jun 29 - Sep 1; sprint 1 = Jun 29-Jul 5, sprint 2 = Jul 6-12, sprint 3 = Jul 13-19.
const TERM = { id: "t", startDate: new Date(D(6, 29)), endDate: new Date(D(9, 1)) };
const NOW = new Date("2026-07-13T14:00:00Z");

function board(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    name: "P",
    slackChannelId: null,
    sprintAnchor: "Monday",
    sprintWeekday: null,
    sprintMeetingId: null,
    projectTerms: [{ term: TERM }],
    ...overrides,
  };
}

const ctx = (now = NOW) => ({ now, lastSuccessAt: null, settings: {} });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadMeetingDates).mockResolvedValue([]);
  vi.mocked(isFeatureEnabledForEveryone).mockResolvedValue(false);
  mockPrisma.task.findMany.mockResolvedValue([]);
  mockPrisma.task.updateMany.mockResolvedValue({ count: 0 });
  mockPrisma.project.findMany.mockResolvedValue([]);
  mockPrisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
});

describe("task-sprints", () => {
  it("leaves the term-end cleanup alone while progress-attention is off", async () => {
    await runTaskSprints(ctx());
    expect(isFeatureEnabledForEveryone).toHaveBeenCalledWith("progress-attention");
    expect(mockPrisma.term.findFirst).not.toHaveBeenCalled();
  });

  it("runs the sprint work with the flag off", async () => {
    const result = await runTaskSprints(ctx());
    expect(result.items).toBe(0);
    expect(mockPrisma.task.findMany).toHaveBeenCalled();
    expect(mockPrisma.project.findMany).toHaveBeenCalled();
  });
});

describe("backfill", () => {
  it("snaps dated tasks to their board sprint start and leaves undated and Backlog tasks alone", async () => {
    mockPrisma.task.findMany
      .mockResolvedValueOnce([
        { id: "a", projectId: "p1", dueAt: new Date(D(7, 8)), startsAt: null },
        { id: "b", projectId: "p1", dueAt: null, startsAt: new Date(D(7, 1)) },
        { id: "c", projectId: "p1", dueAt: new Date(D(7, 9)), startsAt: null },
      ])
      .mockResolvedValueOnce([]);
    mockPrisma.project.findMany.mockResolvedValueOnce([board()]).mockResolvedValue([]);
    mockPrisma.task.updateMany.mockImplementation(async (arg: { where: { id: { in: string[] } } }) => ({
      count: arg.where.id.in.length,
    }));

    const result = await runTaskSprints(ctx());

    const where = mockPrisma.task.findMany.mock.calls[0][0].where;
    expect(where.sprintStartsOn).toBeNull();
    expect(where.status).toEqual({ not: "Backlog" });
    expect(where.OR).toEqual([{ dueAt: { not: null } }, { startsAt: { not: null } }]);
    expect(where.project.is.sprintAnchor).toEqual({ not: "None" });
    expect(where.project.is.kind).toEqual({ in: ["Standard", "CoreBoard"] });

    const updates = mockPrisma.task.updateMany.mock.calls.map((c) => c[0]);
    const byStart = new Map(updates.map((u) => [u.data.sprintStartsOn.getTime(), u.where.id.in]));
    expect(byStart.get(D(7, 6))).toEqual(["a", "c"]);
    expect(byStart.get(D(6, 29))).toEqual(["b"]);
    expect(updates.every((u) => u.where.sprintStartsOn === null)).toBe(true);
    expect(result.items).toBe(3);
  });

  it("is bounded to 500 rows per tick", async () => {
    await runTaskSprints(ctx());
    expect(mockPrisma.task.findMany.mock.calls[0][0].take).toBe(500);
  });

  it("is a no-op when every dated task is already placed", async () => {
    const result = await runTaskSprints(ctx());
    expect(result.items).toBe(0);
    expect(mockPrisma.task.updateMany).not.toHaveBeenCalled();
  });

  it("snaps a date between terms to the next term's first sprint", async () => {
    const next = { id: "t2", startDate: new Date(D(9, 28)), endDate: new Date(D(12, 1)) };
    mockPrisma.task.findMany
      .mockResolvedValueOnce([{ id: "gap", projectId: "p1", dueAt: new Date(D(9, 10)), startsAt: null }])
      .mockResolvedValueOnce([]);
    mockPrisma.project.findMany
      .mockResolvedValueOnce([board({ projectTerms: [{ term: TERM }, { term: next }] })])
      .mockResolvedValue([]);
    mockPrisma.task.updateMany.mockResolvedValue({ count: 1 });
    await runTaskSprints(ctx());
    expect(mockPrisma.task.updateMany.mock.calls[0][0].data.sprintStartsOn.getTime()).toBe(D(9, 28));
  });

  it("skips boards that cannot resolve a sprint and refetches without them", async () => {
    mockPrisma.task.findMany
      .mockResolvedValueOnce([{ id: "x", projectId: "bad", dueAt: new Date(D(7, 8)), startsAt: null }])
      .mockResolvedValueOnce([]);
    mockPrisma.project.findMany.mockResolvedValueOnce([board({ id: "bad", projectTerms: [] })]).mockResolvedValue([]);
    await runTaskSprints(ctx());
    expect(mockPrisma.task.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.task.findMany.mock.calls[1][0].where.projectId).toEqual({ notIn: ["bad"] });
  });

  it("uses the meeting anchor when snapping, so a cancelled meeting extends the sprint", async () => {
    // Meetings Jul 1, Jul 15 (Jul 8 cancelled): Jul 9 sits in the Jul 2-15 sprint.
    vi.mocked(loadMeetingDates).mockResolvedValue([D(7, 1), D(7, 15)]);
    mockPrisma.task.findMany
      .mockResolvedValueOnce([{ id: "m", projectId: "p1", dueAt: new Date(D(7, 9)), startsAt: null }])
      .mockResolvedValueOnce([]);
    mockPrisma.project.findMany
      .mockResolvedValueOnce([board({ sprintAnchor: "Meeting", sprintMeetingId: "mt" })])
      .mockResolvedValue([]);
    mockPrisma.task.updateMany.mockResolvedValue({ count: 1 });
    await runTaskSprints(ctx());
    expect(mockPrisma.task.updateMany.mock.calls[0][0].data.sprintStartsOn.getTime()).toBe(D(7, 2));
  });
});

const OLD = new Date(D(7, 6));

function openTasks(hand: string[], defaulted: string[] = []) {
  mockPrisma.task.findMany.mockImplementation(async (args: { where: { dueAtDefault?: boolean } }) => {
    if (args.where.dueAtDefault === undefined) return [];
    const ids = args.where.dueAtDefault ? defaulted : hand;
    return ids.map((id) => ({ id, sprintStartsOn: OLD }));
  });
}

describe("rollover", () => {
  it("moves unfinished tasks to the current sprint, bumping carry and moving only default deadlines", async () => {
    mockPrisma.project.findMany.mockResolvedValueOnce([board()]);
    openTasks(["a", "b"], ["c"]);

    const result = await runTaskSprints(ctx());

    const [hand, defaulted] = mockPrisma.task.updateMany.mock.calls.map((c) => c[0]);
    const start = new Date(D(7, 13));
    const [handSelect, defaultedSelect] = mockPrisma.task.findMany.mock.calls
      .map((c) => c[0])
      .filter((a) => a.where.dueAtDefault !== undefined);
    expect(hand.where).toEqual({ id: { in: ["a", "b"] } });
    expect(defaulted.where).toEqual({ id: { in: ["c"] } });
    for (const arg of [handSelect, defaultedSelect]) {
      expect(arg.where.projectId).toBe("p1");
      expect(arg.where.archivedAt).toBeNull();
      expect(arg.where.status).toEqual({ in: ["Todo", "InProgress", "InReview"] });
      expect(arg.where.sprintStartsOn).toEqual({ lt: start });
    }
    for (const arg of [hand, defaulted]) {
      expect(arg.data.sprintStartsOn).toEqual(start);
      expect(arg.data.carryCount).toEqual({ increment: 1 });
      expect(arg.data.carriedAt).toEqual(NOW);
    }
    expect(handSelect.where.dueAtDefault).toBe(false);
    expect(hand.data.dueAt).toBeUndefined();
    expect(defaultedSelect.where.dueAtDefault).toBe(true);
    expect(defaulted.data.dueAt).toEqual(new Date(D(7, 19)));
    expect(result.items).toBe(3);
  });

  it("emits a system task.sprint.rolled_over for each moved task", async () => {
    mockPrisma.project.findMany.mockResolvedValueOnce([board()]);
    openTasks(["a"], ["c"]);
    await runTaskSprints(ctx());
    const events = vi.mocked(emitMany).mock.calls.flatMap((c) => c[1]);
    expect(events).toEqual([
      {
        type: "task.sprint.rolled_over",
        entityId: "a",
        actor: { kind: "system" },
        data: { projectId: "p1", from: OLD.toISOString(), to: new Date(D(7, 13)).toISOString(), reason: "rollover" },
        request: undefined,
      },
      {
        type: "task.sprint.rolled_over",
        entityId: "c",
        actor: { kind: "system" },
        data: { projectId: "p1", from: OLD.toISOString(), to: new Date(D(7, 13)).toISOString(), reason: "rollover" },
        request: undefined,
      },
    ]);
  });

  it("emits nothing when a board's write throws", async () => {
    mockPrisma.project.findMany.mockResolvedValueOnce([board()]);
    openTasks(["a"]);
    mockPrisma.task.updateMany.mockRejectedValue(new Error("boom"));
    const result = await runTaskSprints(ctx());
    expect(emitMany).not.toHaveBeenCalled();
    expect(result.note).toContain("1 board(s) failed");
    expect(result.failed).toBe(1);
    expect(result.items).toBe(0);
    expect(result.errors).toEqual(["board p1 rollover: boom"]);
  });

  it("is a no-op on a re-run once everything sits in the current sprint", async () => {
    mockPrisma.project.findMany.mockResolvedValueOnce([board()]);
    const result = await runTaskSprints(ctx());
    expect(result.items).toBe(0);
    expect(result.failed).toBe(0);
    expect(result.note).toBeUndefined();
  });

  it("selects boards with an explicit kind so the Core board is included", async () => {
    mockPrisma.project.findMany.mockResolvedValueOnce([board({ id: "core", kind: "CoreBoard" })]);
    openTasks(["a"]);

    await runTaskSprints(ctx());

    const args = mockPrisma.project.findMany.mock.calls[0][0];
    expect(args.where.kind).toEqual({ in: ["Standard", "CoreBoard"] });
    expect(withStandardProjectsOnly(args).where).toBe(args.where);
    expect(vi.mocked(emitMany).mock.calls[0]![1][0]!.data).toMatchObject({ projectId: "core" });
  });

  it("skips boards whose anchor is None", async () => {
    mockPrisma.project.findMany.mockResolvedValueOnce([]);
    await runTaskSprints(ctx());
    const args = mockPrisma.project.findMany.mock.calls[0][0];
    expect(args.where.sprintAnchor).toEqual({ not: "None" });
    expect(mockPrisma.task.updateMany).not.toHaveBeenCalled();
  });

  it("runs each board in its own transaction and keeps going after a failure", async () => {
    mockPrisma.project.findMany.mockResolvedValueOnce([board({ id: "p1" }), board({ id: "p2" })]);
    mockPrisma.$transaction.mockRejectedValueOnce(new Error("boom")).mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
    openTasks(["a"]);
    const result = await runTaskSprints(ctx());
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(2);
    expect(result.items).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors?.[0]).toMatch(/^board p1 rollover: boom/);
    expect(result.note).toContain("1 board(s) failed");
  });

  it("follows the board's meeting anchor: a cancelled meeting keeps tasks in the extended sprint", async () => {
    // Meetings Jul 1 and Jul 15 (Jul 8 cancelled): on Jul 13 the current sprint is still Jul 2-15.
    vi.mocked(loadMeetingDates).mockResolvedValue([D(7, 1), D(7, 15)]);
    mockPrisma.project.findMany.mockResolvedValueOnce([board({ sprintAnchor: "Meeting", sprintMeetingId: "mt" })]);
    openTasks(["a"], ["b"]);
    await runTaskSprints(ctx());
    const arg = mockPrisma.task.updateMany.mock.calls[0][0];
    expect(arg.data.sprintStartsOn).toEqual(new Date(D(7, 2)));
    const defaulted = mockPrisma.task.updateMany.mock.calls[1][0];
    expect(defaulted.data.dueAt).toEqual(new Date(D(7, 15)));
  });

  it("pages through boards with a cursor", async () => {
    const page = Array.from({ length: 100 }, (_, i) => board({ id: `b${i}` }));
    mockPrisma.project.findMany.mockResolvedValueOnce(page).mockResolvedValueOnce([board({ id: "z" })]);
    await runTaskSprints(ctx());
    expect(mockPrisma.project.findMany.mock.calls[1][0].cursor).toEqual({ id: "b99" });
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(101);
  });

  it("moves nothing between terms and moves into the next term's first sprint on its first day", async () => {
    const WINTER = { id: "w", startDate: new Date(Date.UTC(2027, 0, 5)), endDate: new Date(Date.UTC(2027, 2, 16)) };
    const fall = { id: "f", startDate: new Date(D(9, 14)), endDate: new Date(D(11, 25)) };
    const twoTerms = () => board({ projectTerms: [{ term: fall }, { term: WINTER }] });
    mockPrisma.project.findMany.mockResolvedValueOnce([twoTerms()]);
    await runTaskSprints(ctx(new Date("2026-12-02T15:00:00Z")));
    expect(mockPrisma.task.updateMany).not.toHaveBeenCalled();

    mockPrisma.project.findMany.mockResolvedValueOnce([twoTerms()]);
    openTasks(["a"]);
    await runTaskSprints(ctx(new Date("2027-01-05T15:00:00Z")));
    expect(mockPrisma.task.updateMany.mock.calls[0][0].data.sprintStartsOn).toEqual(new Date(Date.UTC(2027, 0, 5)));
  });

  it("uses the Eastern date: late Sunday ET has not yet reached the new sprint", async () => {
    mockPrisma.project.findMany.mockResolvedValueOnce([board()]);
    openTasks(["a"]);
    await runTaskSprints(ctx(new Date("2026-07-13T02:00:00Z")));
    expect(mockPrisma.task.updateMany.mock.calls[0][0].data.sprintStartsOn).toEqual(new Date(D(7, 6)));
  });
});
