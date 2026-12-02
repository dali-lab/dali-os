import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn() };
});
vi.mock("~/projects/lib/sprint-boundaries.server", () => ({ loadMeetingDates: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { loadMeetingDates } from "~/projects/lib/sprint-boundaries.server";
import { runListSprints, LIST_SPRINTS_TOOL } from "~/mcp/tools/list-sprints";

const mockPrisma = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  term: { findMany: ReturnType<typeof vi.fn> };
  task: { findMany: ReturnType<typeof vi.fn> };
};

const term = (code: string, sortKey: number, start: string, end: string) => ({
  id: `t-${code}`,
  code,
  sortKey,
  startDate: new Date(start),
  endDate: new Date(end),
});

function board(over: Record<string, unknown> = {}, terms = [term("26W", 1, "2026-01-05T00:00:00Z", "2026-01-20T00:00:00Z")]) {
  mockPrisma.project.findUnique.mockResolvedValue({
    id: "p1",
    kind: "Standard",
    sprintAnchor: "Monday",
    sprintWeekday: null,
    sprintMeetingId: null,
    projectTerms: terms.map((t) => ({ termId: t.id })),
    ...over,
  });
  mockPrisma.term.findMany.mockResolvedValue([...terms].sort((a, b) => a.sortKey - b.sortKey));
}

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 14, 12));
  mockPrisma.task.findMany.mockResolvedValue([]);
  vi.mocked(isCore).mockResolvedValue(false);
});

afterEach(() => vi.useRealTimers());

describe("list_sprints", () => {
  it("scope is read", () => {
    expect(LIST_SPRINTS_TOOL.requiredScope).toBe("mcp:read");
    expect(LIST_SPRINTS_TOOL.description).not.toMatch(/by its dates/);
  });

  it("returns no sprints for a missing project", async () => {
    mockPrisma.project.findUnique.mockResolvedValueOnce(null);
    expect(await runListSprints("u1", { projectId: "nope" })).toEqual({ sprints: [] });
  });

  it("cuts a Monday board into weeks, folds the short final stub and flags the current sprint", async () => {
    board();
    const out = await runListSprints("u1", { projectId: "p1" });
    expect(out.anchor).toBe("Monday");
    expect(out.sprints.map((s) => [s.number, s.startsOn, s.endsOn, s.dueDefault, s.phase, s.current])).toEqual([
      [1, "2026-01-05", "2026-01-11", "2026-01-11", "past", false],
      [2, "2026-01-12", "2026-01-20", "2026-01-20", "current", true],
    ]);
    expect(out.sprints[1]).toMatchObject({ label: "Sprint 2", term: "26W", startsAt: "2026-01-12T00:00:00.000Z", endsAt: "2026-01-21T00:00:00.000Z" });
  });

  it("numbers the days before the first Monday as Sprint 1", async () => {
    board({}, [term("27W", 1, "2027-01-05T00:00:00Z", "2027-01-17T00:00:00Z")]);
    const out = await runListSprints("u1", { projectId: "p1" });
    expect(out.sprints.map((s) => [s.number, s.startsOn, s.endsOn])).toEqual([
      [1, "2027-01-05", "2027-01-10"],
      [2, "2027-01-11", "2027-01-17"],
    ]);
  });

  it("flags no sprint as current between terms", async () => {
    vi.setSystemTime(new Date(2026, 11, 2, 12));
    board({}, [term("26F", 1, "2026-09-14T00:00:00Z", "2026-11-25T00:00:00Z"), term("27W", 2, "2027-01-05T00:00:00Z", "2027-03-16T00:00:00Z")]);
    const out = await runListSprints("u1", { projectId: "p1" });
    expect(out.sprints.some((s) => s.current)).toBe(false);
    expect(out.sprints.find((s) => s.term === "27W")).toMatchObject({ number: 1, startsOn: "2027-01-05", phase: "upcoming" });
  });

  it("starts a Weekday board's sprints on the chosen weekday", async () => {
    board({ sprintAnchor: "Weekday", sprintWeekday: 3 });
    const out = await runListSprints("u1", { projectId: "p1" });
    expect(out.sprints.map((s) => [s.number, s.startsOn, s.endsOn, s.dueDefault])).toEqual([
      [1, "2026-01-05", "2026-01-06", "2026-01-06"],
      [2, "2026-01-07", "2026-01-13", "2026-01-13"],
      [3, "2026-01-14", "2026-01-20", "2026-01-20"],
    ]);
    expect(out.sprints[2].current).toBe(true);
  });

  it("ends a Meeting board's sprints on the meeting day and keeps the meeting as the default deadline", async () => {
    board({ sprintAnchor: "Meeting", sprintMeetingId: "m1" });
    vi.mocked(loadMeetingDates).mockResolvedValue([day("2026-01-08"), day("2026-01-15")]);
    const out = await runListSprints("u1", { projectId: "p1" });
    expect(loadMeetingDates).toHaveBeenCalledWith("m1", day("2026-01-05"), day("2026-01-20"));
    expect(out.sprints.map((s) => [s.number, s.startsOn, s.endsOn, s.dueDefault])).toEqual([
      [1, "2026-01-05", "2026-01-08", "2026-01-08"],
      [2, "2026-01-09", "2026-01-20", "2026-01-15"],
    ]);
  });

  it("returns an empty list with a note for anchor None, still listing lab weeks", async () => {
    board({ sprintAnchor: "None" });
    const out = await runListSprints("u1", { projectId: "p1" });
    expect(out.sprints).toEqual([]);
    expect(out.anchor).toBe("None");
    expect(out.note).toMatch(/no sprints/);
    expect(out.labWeeks![0].term).toBe("26W");
    expect(mockPrisma.task.findMany).not.toHaveBeenCalled();
  });

  it("counts planned, done and carried tasks per sprint", async () => {
    board();
    mockPrisma.task.findMany.mockResolvedValue([
      { sprintStartsOn: new Date("2026-01-12T00:00:00Z"), status: "Done", carryCount: 0 },
      { sprintStartsOn: new Date("2026-01-12T00:00:00Z"), status: "Todo", carryCount: 2 },
      { sprintStartsOn: new Date("2026-01-05T00:00:00Z"), status: "Done", carryCount: 1 },
    ]);
    const out = await runListSprints("u1", { projectId: "p1" });
    expect(out.sprints.map((s) => [s.taskCount, s.doneCount, s.carriedCount])).toEqual([
      [1, 1, 1],
      [2, 1, 1],
    ]);
    expect(mockPrisma.task.findMany.mock.calls[0][0].where).toMatchObject({ projectId: "p1", archivedAt: null });
  });

  it("uses every lab term for the Core board and keeps it from non-Core callers", async () => {
    board({ kind: "CoreBoard", projectTerms: [] });
    mockPrisma.term.findMany.mockResolvedValue([term("26W", 1, "2026-01-05T00:00:00Z", "2026-01-11T00:00:00Z")]);
    await expect(runListSprints("u1", { projectId: "p1" })).rejects.toMatchObject({ status: 403 });
    vi.mocked(isCore).mockResolvedValue(true);
    const out = await runListSprints("u1", { projectId: "p1" });
    expect(out.sprints.map((s) => s.term)).toEqual(["26W"]);
  });

  it("orders terms by sort key and restarts numbering per term", async () => {
    board({}, [
      term("26S", 2, "2026-03-30T00:00:00Z", "2026-04-05T00:00:00Z"),
      term("26W", 1, "2026-01-05T00:00:00Z", "2026-01-11T00:00:00Z"),
    ]);
    const out = await runListSprints("u1", { projectId: "p1" });
    expect(out.sprints.map((s) => [s.term, s.number, s.phase])).toEqual([
      ["26W", 1, "past"],
      ["26S", 1, "upcoming"],
    ]);
  });
});
