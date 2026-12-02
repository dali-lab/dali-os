import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn().mockResolvedValue({}) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("../sprint-boundaries.server", () => ({ loadMeetingDates: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { loadMeetingDates } from "../sprint-boundaries.server";
import {
  currentSprintStart,
  defaultDeadlineForSprint,
  educationDefaultDeadline,
  endOfLabWeek,
  resolveTaskDeadline,
  isProductTrackingOn,
  loadBoardSprintContext,
  resnapProjectTasks,
  resolveDeadline,
  resolveSprintStart,
  snapToBoardSprint,
  sprintAt,
} from "../task-sprint.server";
import { ms, sprintContext } from "./helpers/sprint-context";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  project: { findUnique: Fn };
  term: { findMany: Fn };
  task: { findMany: Fn; updateMany: Fn };
  educationSession: { findFirst: Fn };
  $transaction: Fn;
};

const TERM = { id: "t26f", startDate: new Date("2026-09-14T00:00:00Z"), endDate: new Date("2026-11-27T00:00:00Z") };
const project = (over: Record<string, unknown> = {}) => ({
  kind: "Standard",
  sprintAnchor: "Monday",
  sprintWeekday: null,
  sprintMeetingId: null,
  projectTerms: [{ termId: "t26f" }],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.project.findUnique.mockResolvedValue(project());
  db.term.findMany.mockResolvedValue([TERM]);
  db.$transaction.mockImplementation(async (ops: unknown[]) => Promise.all(ops));
  db.task.updateMany.mockResolvedValue({ count: 1 });
});

describe("loadBoardSprintContext", () => {
  const now = new Date("2026-10-07T15:00:00Z");

  it("returns null for a missing project", async () => {
    db.project.findUnique.mockResolvedValue(null);
    expect(await loadBoardSprintContext("p1", now)).toBeNull();
  });

  it("builds sprints only for terms the project runs", async () => {
    db.term.findMany.mockResolvedValue([TERM, { ...TERM, id: "t27w", startDate: new Date("2027-01-04T00:00:00Z"), endDate: new Date("2027-03-12T00:00:00Z") }]);
    const ctx = await loadBoardSprintContext("p1", now);
    expect(ctx!.terms.map((t) => [t.id, t.runs])).toEqual([["t26f", true], ["t27w", false]]);
    expect(ctx!.todayMs).toBe(ms("2026-10-07"));
    expect(currentSprintStart(ctx!)).toBe(ms("2026-10-05"));
  });

  it("runs the Core board in every term", async () => {
    db.project.findUnique.mockResolvedValue(project({ kind: "CoreBoard", projectTerms: [] }));
    const ctx = await loadBoardSprintContext("core", now);
    expect(ctx!.terms[0]!.runs).toBe(true);
  });

  it("expands the meeting only for the Meeting anchor", async () => {
    await loadBoardSprintContext("p1", now);
    expect(loadMeetingDates).not.toHaveBeenCalled();
    db.project.findUnique.mockResolvedValue(project({ sprintAnchor: "Meeting", sprintMeetingId: "m1" }));
    vi.mocked(loadMeetingDates).mockResolvedValue([ms("2026-09-16"), ms("2026-09-23")]);
    const ctx = await loadBoardSprintContext("p1", now);
    expect(loadMeetingDates).toHaveBeenCalledWith("m1", ms("2026-09-14"), ms("2026-11-27"));
    expect(ctx!.terms[0]!.sprints.slice(0, 2).map((s) => s.startsOn)).toEqual([ms("2026-09-14"), ms("2026-09-17")]);
  });
});

describe("snapping and defaults", () => {
  const ctx = sprintContext();

  it("snaps a date to its sprint start, and gaps to the next sprint", () => {
    expect(snapToBoardSprint(ctx, ms("2026-10-08"))).toBe(ms("2026-10-05"));
    expect(snapToBoardSprint(ctx, ms("2026-08-01"))).toBe(ms("2026-09-14"));
    expect(snapToBoardSprint(ctx, ms("2027-01-01"))).toBe(ctx.terms[0]!.sprints.at(-1)!.startsOn);
  });

  it("finds the sprint that starts on a day, or none", () => {
    const first = ctx.terms[0]!.sprints[0]!;
    expect(sprintAt(ctx, first.startsOn)).toEqual(first);
    expect(sprintAt(ctx, first.startsOn + 1)).toBeNull();
    expect(sprintAt(ctx, null)).toBeNull();
  });

  it("returns null for boards with no sprints", () => {
    expect(snapToBoardSprint(sprintContext({ anchor: "None" }), ms("2026-10-08"))).toBeNull();
    expect(currentSprintStart(sprintContext({ anchor: "None" }))).toBeNull();
  });

  it("uses the last day of the sprint as the default deadline", () => {
    expect(defaultDeadlineForSprint(ctx, ms("2026-10-05"))).toEqual(new Date(ms("2026-10-11")));
    expect(defaultDeadlineForSprint(ctx, null)).toBeNull();
    expect(defaultDeadlineForSprint(ctx, ms("2026-10-06"))).toBeNull();
  });
});

describe("resolveSprintStart", () => {
  const ctx = sprintContext();

  it("prefers an explicit start, then dates, then the current sprint, and never plans Backlog", () => {
    expect(resolveSprintStart(ctx, { status: "Todo", explicitSprintStart: new Date(ms("2026-10-14")), dueAt: new Date(ms("2026-10-30")) })).toBe(ms("2026-10-12"));
    expect(resolveSprintStart(ctx, { status: "Todo", dueAt: new Date(ms("2026-10-20")) })).toBe(ms("2026-10-19"));
    expect(resolveSprintStart(ctx, { status: "Todo", startsAt: new Date(ms("2026-10-20")) })).toBe(ms("2026-10-19"));
    expect(resolveSprintStart(ctx, { status: "Todo" })).toBe(ms("2026-10-05"));
    expect(resolveSprintStart(ctx, { status: "Backlog", dueAt: new Date(ms("2026-10-20")) })).toBeNull();
    expect(resolveSprintStart(ctx, { status: "Backlog", explicitSprintStart: new Date(ms("2026-10-14")) })).toBe(ms("2026-10-12"));
  });
});

describe("resolveDeadline", () => {
  const ctx = sprintContext();
  const sprintStart = ms("2026-10-05");

  it("keeps a hand-set deadline as not default", () => {
    const due = new Date(ms("2026-10-20"));
    expect(resolveDeadline(ctx, { status: "Todo", dueAt: due, sprintStart, fill: true })).toEqual({ dueAt: due, dueAtDefault: false });
  });

  it("fills only when asked and outside Backlog", () => {
    expect(resolveDeadline(ctx, { status: "Todo", dueAt: null, sprintStart, fill: true })).toEqual({ dueAt: new Date(ms("2026-10-11")), dueAtDefault: true });
    expect(resolveDeadline(ctx, { status: "Todo", dueAt: null, sprintStart, fill: false })).toEqual({ dueAt: null, dueAtDefault: false });
    expect(resolveDeadline(ctx, { status: "Backlog", dueAt: null, sprintStart, fill: true })).toEqual({ dueAt: null, dueAtDefault: false });
    expect(resolveDeadline(ctx, { status: "Todo", dueAt: null, sprintStart: null, fill: true })).toEqual({ dueAt: null, dueAtDefault: false });
  });
});

describe("isProductTrackingOn", () => {
  it("evaluates the product-tracking flag for the user", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    expect(await isProductTrackingOn("u1")).toBe(true);
    expect(isFeatureEnabled).toHaveBeenCalledWith("product-tracking", "u1", {}, undefined);
  });
});

describe("resnapProjectTasks", () => {
  const now = new Date("2026-10-07T15:00:00Z");
  const row = (id: string, start: string, dueAtDefault = false) => ({ id, sprintStartsOn: new Date(start), dueAtDefault });

  it("only reads open, planned, unarchived tasks of the project", async () => {
    db.task.findMany.mockResolvedValue([]);
    await resnapProjectTasks("p1", now);
    expect(db.task.findMany.mock.calls[0]![0].where).toEqual({
      projectId: "p1",
      archivedAt: null,
      status: { notIn: ["Done", "Cancelled"] },
      sprintStartsOn: { not: null },
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("moves tasks to the new sprint starts and recomputes only default deadlines", async () => {
    db.project.findUnique.mockResolvedValue(project({ sprintAnchor: "Weekday", sprintWeekday: 3 }));
    db.task.findMany.mockResolvedValue([
      row("a", "2026-10-05T00:00:00Z", true),
      row("b", "2026-10-05T00:00:00Z", false),
    ]);
    const out = await resnapProjectTasks("p1", now);
    expect(out).toEqual({ resnapped: 2 });
    const calls = db.task.updateMany.mock.calls.map((c) => c[0]);
    expect(calls[0]).toEqual({ where: { id: { in: ["a", "b"] } }, data: { sprintStartsOn: new Date(ms("2026-09-30")) } });
    expect(calls[1]).toEqual({ where: { id: { in: ["a"] } }, data: { dueAt: new Date(ms("2026-10-06")) } });
    expect(calls).toHaveLength(2);
  });

  it("leaves tasks already on a boundary alone unless their default deadline needs recomputing", async () => {
    db.task.findMany.mockResolvedValue([row("a", "2026-10-05T00:00:00Z", false)]);
    expect(await resnapProjectTasks("p1", now)).toEqual({ resnapped: 0 });
    expect(db.task.updateMany).not.toHaveBeenCalled();
  });

  it("clears the sprint on boards switched to no sprints", async () => {
    db.project.findUnique.mockResolvedValue(project({ sprintAnchor: "None" }));
    db.task.findMany.mockResolvedValue([row("a", "2026-10-05T00:00:00Z")]);
    await resnapProjectTasks("p1", now);
    expect(db.task.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["a"] } }, data: { sprintStartsOn: null } });
  });

  it("does nothing for a missing project", async () => {
    db.project.findUnique.mockResolvedValue(null);
    expect(await resnapProjectTasks("p1", now)).toEqual({ resnapped: 0 });
    expect(db.task.findMany).not.toHaveBeenCalled();
  });
});

describe("endOfLabWeek", () => {
  it.each([
    ["2026-10-05", "2026-10-11"],
    ["2026-10-09", "2026-10-11"],
    ["2026-10-11", "2026-10-11"],
  ])("%s ends on the Sunday %s", (day, sunday) => {
    expect(endOfLabWeek(ms(day))).toBe(ms(sunday));
  });
});

describe("educationDefaultDeadline", () => {
  const now = new Date("2026-10-07T15:00:00Z");

  it("is the day before the offering's next session, as a date at UTC midnight", async () => {
    db.educationSession.findFirst.mockResolvedValue({ datetime: new Date("2026-10-15T22:00:00Z") });
    expect((await educationDefaultDeadline("o1", now)).toISOString()).toBe("2026-10-14T00:00:00.000Z");
    expect(db.educationSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { offeringId: "o1", datetime: { gte: now } }, orderBy: { datetime: "asc" } }),
    );
  });

  it("reads the session's day in Eastern time", async () => {
    db.educationSession.findFirst.mockResolvedValue({ datetime: new Date("2026-10-16T01:00:00Z") });
    expect((await educationDefaultDeadline("o1", now)).toISOString()).toBe("2026-10-14T00:00:00.000Z");
  });

  it("never lands before today when the session is tomorrow or later today", async () => {
    db.educationSession.findFirst.mockResolvedValue({ datetime: new Date("2026-10-08T18:00:00Z") });
    expect((await educationDefaultDeadline("o1", now)).toISOString()).toBe("2026-10-07T00:00:00.000Z");
    db.educationSession.findFirst.mockResolvedValue({ datetime: new Date("2026-10-07T21:00:00Z") });
    expect((await educationDefaultDeadline("o1", now)).toISOString()).toBe("2026-10-07T00:00:00.000Z");
  });

  it("falls back to the end of the week with no session left or no offering", async () => {
    db.educationSession.findFirst.mockResolvedValue(null);
    expect((await educationDefaultDeadline("o1", now)).toISOString()).toBe("2026-10-11T00:00:00.000Z");
    db.educationSession.findFirst.mockClear();
    expect((await educationDefaultDeadline(null, now)).toISOString()).toBe("2026-10-11T00:00:00.000Z");
    expect(db.educationSession.findFirst).not.toHaveBeenCalled();
  });
});

describe("resolveTaskDeadline", () => {
  const now = new Date("2026-10-07T15:00:00Z");
  const edu = sprintContext({ anchor: "None", kind: "EducationBoard" });
  const input = { status: "Todo", dueAt: null, sprintStart: null, fill: true };

  it("fills the Education default and marks it as a default", async () => {
    db.educationSession.findFirst.mockResolvedValue({ datetime: new Date("2026-10-15T22:00:00Z") });
    expect(await resolveTaskDeadline(edu, { ...input, offeringId: "o1" }, now)).toEqual({
      dueAt: new Date("2026-10-14T00:00:00Z"),
      dueAtDefault: true,
    });
  });

  it("keeps a hand-picked deadline and leaves Backlog and unfilled tasks without one", async () => {
    const picked = new Date("2026-10-20T00:00:00Z");
    expect(await resolveTaskDeadline(edu, { ...input, dueAt: picked }, now)).toEqual({ dueAt: picked, dueAtDefault: false });
    expect(await resolveTaskDeadline(edu, { ...input, status: "Backlog" }, now)).toEqual({ dueAt: null, dueAtDefault: false });
    expect(await resolveTaskDeadline(edu, { ...input, fill: false }, now)).toEqual({ dueAt: null, dueAtDefault: false });
  });

  it("uses the sprint default on every other board", async () => {
    const std = sprintContext({ anchor: "Monday" });
    const start = std.terms[0]!.sprints[3]!.startsOn;
    const out = await resolveTaskDeadline(std, { ...input, sprintStart: start }, now);
    expect(out).toEqual(resolveDeadline(std, { ...input, sprintStart: start }));
    expect(db.educationSession.findFirst).not.toHaveBeenCalled();
  });
});

describe("anchor None", () => {
  const edu = sprintContext({ anchor: "None", kind: "EducationBoard" });

  it("never plans a task in a sprint", () => {
    expect(currentSprintStart(edu)).toBeNull();
    expect(snapToBoardSprint(edu, ms("2026-10-07"))).toBeNull();
    expect(resolveSprintStart(edu, { status: "InProgress", dueAt: new Date("2026-10-08") })).toBeNull();
    expect(resolveSprintStart(edu, { status: "Todo", explicitSprintStart: new Date("2026-10-05") })).toBeNull();
  });
});
