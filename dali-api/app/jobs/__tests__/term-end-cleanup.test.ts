import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  flag: vi.fn(),
  termFindFirst: vi.fn(),
  taskFindMany: vi.fn(),
  taskUpdateMany: vi.fn(),
  projectFindMany: vi.fn(),
  epicFindMany: vi.fn(),
  epicUpdateMany: vi.fn(),
  rollups: vi.fn(),
  emit: vi.fn(),
  emitMany: vi.fn(),
}));

const tx = { task: { updateMany: m.taskUpdateMany }, epic: { updateMany: m.epicUpdateMany } };

vi.mock("~/lib/db.server", () => ({
  prisma: {
    term: { findFirst: m.termFindFirst },
    task: { findMany: m.taskFindMany },
    project: { findMany: m.projectFindMany },
    epic: { findMany: m.epicFindMany },
  },
}));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabledForEveryone: m.flag }));
vi.mock("~/lib/events/emit.server", () => ({
  SYSTEM: { kind: "system" },
  memberActor: (id: string) => ({ kind: "member", id }),
  afterCommit: vi.fn(),
  withEventsTx: (_t: unknown, fn: (t: unknown) => unknown) => fn(tx),
  withEvents: (fn: (t: unknown) => unknown) => fn(tx),
  emit: m.emit,
  emitMany: m.emitMany,
}));
vi.mock("~/projects/lib/rollup-status.server", () => ({ loadProjectRollups: m.rollups }));

import { runTermEndCleanup, CLOSE_BATCH } from "../term-end-cleanup.server";
import { jobFailures } from "~/lib/job-failures.server";

const DAY = 86_400_000;
const NOW = new Date("2026-12-01T12:00:00Z");
const FAR = Date.now() + 60_000;
const TERM = { startDate: new Date("2026-09-14T00:00:00Z"), endDate: new Date("2026-11-25T00:00:00Z") };

beforeEach(() => {
  vi.clearAllMocks();
  m.flag.mockResolvedValue(true);
  m.termFindFirst.mockResolvedValue(TERM);
  m.taskFindMany.mockResolvedValue([]);
  m.projectFindMany.mockResolvedValue([]);
  m.epicFindMany.mockResolvedValue([]);
  m.taskUpdateMany.mockImplementation(async (a: { where: { id: { in: string[] } } }) => ({ count: a.where.id.in.length }));
  m.epicUpdateMany.mockImplementation(async (a: { where: { id: { in: string[] } } }) => ({ count: a.where.id.in.length }));
  m.rollups.mockResolvedValue({ epics: new Map(), stories: new Map() });
});

const run = (at = NOW, deadline = FAR) => runTermEndCleanup(at, deadline, jobFailures("test"));

describe("term-end cleanup gating", () => {
  it("does nothing while progress-attention is not on for everyone", async () => {
    m.flag.mockResolvedValue(false);
    await expect(run()).resolves.toEqual({ epicsArchived: 0, tasksClosed: 0, truncated: false });
    expect(m.flag).toHaveBeenCalledWith("progress-attention");
    expect(m.termFindFirst).not.toHaveBeenCalled();
    expect(m.taskFindMany).not.toHaveBeenCalled();
  });

  it("does nothing when no term has ended", async () => {
    m.termFindFirst.mockResolvedValue(null);
    await run();
    expect(m.termFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { endDate: { lt: NOW } } }));
    expect(m.taskFindMany).not.toHaveBeenCalled();
  });

  it("stops sweeping once the term ended more than 30 days ago", async () => {
    await run(new Date(TERM.endDate.getTime() + 31 * DAY));
    expect(m.taskFindMany).not.toHaveBeenCalled();
    await run(new Date(TERM.endDate.getTime() + 30 * DAY));
    expect(m.taskFindMany).toHaveBeenCalled();
  });
});

describe("closing untouched backlog", () => {
  it("selects only Standard Active, unarchived Backlog tasks untouched since before the term started", async () => {
    await run();
    expect(m.taskFindMany.mock.calls[0]![0].where).toEqual({
      status: "Backlog",
      archivedAt: null,
      activityAt: { lt: TERM.startDate },
      project: { is: { kind: "Standard", status: "Active" } },
    });
  });

  it("cancels them with autoClosedAt and leaves activityAt alone", async () => {
    m.taskFindMany.mockResolvedValueOnce([
      { id: "a", projectId: "p1" },
      { id: "b", projectId: "p2" },
    ]);
    const result = await run();
    expect(m.taskUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["a", "b"] }, status: "Backlog", activityAt: { lt: TERM.startDate } },
      data: { status: "Cancelled", autoClosedAt: NOW },
    });
    expect(result.tasksClosed).toBe(2);
    expect(m.emitMany.mock.calls[0]![1]).toEqual([
      expect.objectContaining({ type: "task.status.changed", entityId: "a", data: { from: "Backlog", to: "Cancelled", projectId: "p1" } }),
      expect.objectContaining({ type: "task.status.changed", entityId: "b" }),
    ]);
  });

  it("keeps going while batches come back full, and stops on a short one", async () => {
    const full = Array.from({ length: CLOSE_BATCH }, (_, i) => ({ id: `t${i}`, projectId: "p1" }));
    m.taskFindMany.mockResolvedValueOnce(full).mockResolvedValueOnce([{ id: "last", projectId: "p1" }]);
    const result = await run();
    expect(result.tasksClosed).toBe(CLOSE_BATCH + 1);
    expect(m.taskFindMany).toHaveBeenCalledTimes(2);
  });

  it("finds nothing the second time because the first run cancelled them", async () => {
    m.taskFindMany.mockResolvedValueOnce([{ id: "a", projectId: "p1" }]).mockResolvedValue([]);
    expect((await run()).tasksClosed).toBe(1);
    expect((await run()).tasksClosed).toBe(0);
    expect(m.taskUpdateMany).toHaveBeenCalledTimes(1);
  });

  it("stops at the time budget and says so", async () => {
    const result = await run(NOW, Date.now() - 1);
    expect(result.truncated).toBe(true);
    expect(m.taskFindMany).not.toHaveBeenCalled();
  });
});

describe("archiving finished epics", () => {
  const done = { effective: "Done" };

  beforeEach(() => {
    m.projectFindMany.mockResolvedValueOnce([{ id: "p1" }]).mockResolvedValue([]);
    m.epicFindMany.mockResolvedValue([{ id: "e1" }, { id: "e2" }, { id: "e3" }]);
    m.rollups.mockResolvedValue({
      stories: new Map(),
      epics: new Map([
        ["e1", done],
        ["e2", { effective: "InProgress" }],
        ["e3", done],
      ]),
    });
  });

  it("archives only epics whose effective status is Done, as the system", async () => {
    const result = await run();
    expect(m.epicUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["e1", "e3"] }, archivedAt: null },
      data: { archivedAt: NOW, archivedById: null },
    });
    expect(result.epicsArchived).toBe(2);
    expect(m.emit).toHaveBeenCalledTimes(2);
    expect(m.emit.mock.calls[0]![1]).toMatchObject({ type: "epic.updated", entityId: "e1", actor: { kind: "system" } });
  });

  it("only looks at unarchived epics on Standard Active projects that were planned to end by the term's end", async () => {
    await run();
    expect(m.projectFindMany.mock.calls[0]![0].where).toEqual({
      kind: "Standard",
      status: "Active",
      epics: { some: { archivedAt: null, endsAt: { lte: TERM.endDate } } },
    });
    expect(m.epicFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId: "p1", archivedAt: null, endsAt: { lte: TERM.endDate } } }),
    );
  });

  it("writes nothing when no epic is Done", async () => {
    m.rollups.mockResolvedValue({ stories: new Map(), epics: new Map([["e1", { effective: "Todo" }]]) });
    expect((await run()).epicsArchived).toBe(0);
    expect(m.epicUpdateMany).not.toHaveBeenCalled();
  });

  it("records a failing project and carries on with the next", async () => {
    m.projectFindMany.mockReset();
    m.projectFindMany.mockResolvedValueOnce([{ id: "bad" }, { id: "p1" }]).mockResolvedValue([]);
    m.rollups.mockRejectedValueOnce(new Error("boom")).mockResolvedValue({
      stories: new Map(),
      epics: new Map([["e1", done]]),
    });
    const failures = jobFailures("test");
    const result = await runTermEndCleanup(NOW, FAR, failures);
    expect(failures.count).toBe(1);
    expect(failures.result().errors[0]).toContain("project bad epic archive");
    expect(result.epicsArchived).toBe(1);
  });
});
