import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../sprint-boundaries.server", () => ({ loadMeetingDates: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emitMany } from "~/lib/events/emit.server";
import { loadMeetingDates } from "../sprint-boundaries.server";
import {
  currentSprintStart,
  defaultDeadlineForSprint,
  educationDefaultDeadline,
  endOfLabWeek,
  resolveTaskDeadline,
  loadBoardSprintContext,
  moveTasksToSprint,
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
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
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

  it("leaves the deadline empty when the board doesn't require one", () => {
    expect(resolveDeadline(ctx, { status: "Todo", dueAt: null, sprintStart, fill: false })).toEqual({ dueAt: null, dueAtDefault: false });
  });

  it("fills outside Backlog and only when a sprint is known", () => {
    expect(resolveDeadline(ctx, { status: "Todo", dueAt: null, sprintStart, fill: true })).toEqual({ dueAt: new Date(ms("2026-10-11")), dueAtDefault: true });
    expect(resolveDeadline(ctx, { status: "Backlog", dueAt: null, sprintStart, fill: true })).toEqual({ dueAt: null, dueAtDefault: false });
    expect(resolveDeadline(ctx, { status: "Todo", dueAt: null, sprintStart: null, fill: true })).toEqual({ dueAt: null, dueAtDefault: false });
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
    expect(emitMany).not.toHaveBeenCalled();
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
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(db, [
      {
        type: "task.sprint.rolled_over",
        entityId: "a",
        actor: { kind: "system" },
        data: { projectId: "p1", from: "2026-10-05T00:00:00.000Z", to: "2026-09-30T00:00:00.000Z", reason: "resnap" },
        request: undefined,
      },
      {
        type: "task.sprint.rolled_over",
        entityId: "b",
        actor: { kind: "system" },
        data: { projectId: "p1", from: "2026-10-05T00:00:00.000Z", to: "2026-09-30T00:00:00.000Z", reason: "resnap" },
        request: undefined,
      },
    ]);
  });

  it("attributes the moves to the given actor", async () => {
    db.project.findUnique.mockResolvedValue(project({ sprintAnchor: "Weekday", sprintWeekday: 3 }));
    db.task.findMany.mockResolvedValue([row("a", "2026-10-05T00:00:00Z")]);
    await resnapProjectTasks("p1", now, { kind: "member", userId: "u1" });
    expect(vi.mocked(emitMany).mock.calls[0]![1][0]!.actor).toEqual({ kind: "member", userId: "u1" });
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

describe("moveTasksToSprint", () => {
  const start = new Date("2026-10-12T00:00:00Z");
  const args = { projectId: "p1", where: { projectId: "p1" }, data: { sprintStartsOn: start }, reason: "rollover" as const };

  it("updates by the selected ids and emits only for tasks whose sprint changed", async () => {
    db.task.findMany.mockResolvedValue([
      { id: "a", sprintStartsOn: new Date("2026-10-05T00:00:00Z") },
      { id: "b", sprintStartsOn: start },
      { id: "c", sprintStartsOn: null },
    ]);
    expect(await moveTasksToSprint(args)).toBe(3);
    expect(db.task.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["a", "b", "c"] } }, data: args.data });
    const events = vi.mocked(emitMany).mock.calls[0]![1];
    expect(events.map((e) => [e.entityId, (e.data as { from: string | null }).from])).toEqual([
      ["a", "2026-10-05T00:00:00.000Z"],
      ["c", null],
    ]);
  });

  it("splits more than 200 moved tasks across emitMany calls", async () => {
    db.task.findMany.mockResolvedValue(
      Array.from({ length: 450 }, (_, i) => ({ id: `t${i}`, sprintStartsOn: null })),
    );
    await moveTasksToSprint(args);
    expect(vi.mocked(emitMany).mock.calls.map((c) => c[1].length)).toEqual([200, 200, 50]);
  });

  it("writes and emits nothing when no task matches", async () => {
    db.task.findMany.mockResolvedValue([]);
    expect(await moveTasksToSprint(args)).toBe(0);
    expect(db.task.updateMany).not.toHaveBeenCalled();
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.task.findMany.mockResolvedValue([{ id: "a", sprintStartsOn: null }]);
    db.task.updateMany.mockRejectedValue(new Error("boom"));
    await expect(moveTasksToSprint(args)).rejects.toThrow("boom");
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("uses a passed tx instead of opening one", async () => {
    const tx = {
      task: { findMany: vi.fn().mockResolvedValue([{ id: "a", sprintStartsOn: null }]), updateMany: vi.fn() },
    } as never;
    await moveTasksToSprint(args, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(vi.mocked(emitMany).mock.calls[0]![0]).toBe(tx);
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

  it("keeps a hand-picked deadline and leaves Backlog tasks without one", async () => {
    const picked = new Date("2026-10-20T00:00:00Z");
    expect(await resolveTaskDeadline(edu, { ...input, dueAt: picked }, now)).toEqual({ dueAt: picked, dueAtDefault: false });
    expect(await resolveTaskDeadline(edu, { ...input, status: "Backlog" }, now)).toEqual({ dueAt: null, dueAtDefault: false });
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
