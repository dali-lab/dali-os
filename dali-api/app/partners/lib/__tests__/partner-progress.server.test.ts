import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { task: { findMany: vi.fn() } } }));
vi.mock("~/projects/lib/task-sprint.server", () => ({ loadBoardSprintContext: vi.fn() }));
vi.mock("~/projects/lib/rollup-status.server", () => ({ loadProjectRollups: vi.fn() }));
vi.mock("~/core/lib/milestones.server", () => ({ listShowOnProjectsMilestones: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { loadBoardSprintContext } from "~/projects/lib/task-sprint.server";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { listShowOnProjectsMilestones } from "~/core/lib/milestones.server";
import { loadPartnerProgress } from "../partner-progress.server";

const d = (s: string) => Date.parse(`${s}T00:00:00Z`);
const sprint = (n: number, start: string, end: string) => ({
  number: n,
  startsOn: d(start),
  endsOn: d(end),
  dueDefault: d(end),
});

const ctx = (over: Record<string, unknown> = {}) => ({
  projectId: "p1",
  kind: "Standard",
  anchor: "Monday",
  weekday: null,
  meetingId: null,
  todayMs: d("2026-04-22"),
  terms: [
    {
      id: "t1",
      code: "26S",
      startMs: d("2026-03-30"),
      endMs: d("2026-06-10"),
      runs: true,
      sprints: [sprint(3, "2026-04-13", "2026-04-19"), sprint(4, "2026-04-20", "2026-04-26")],
    },
  ],
  ...over,
});

const mocks = {
  ctx: vi.mocked(loadBoardSprintContext),
  rollups: vi.mocked(loadProjectRollups),
  milestones: vi.mocked(listShowOnProjectsMilestones),
  tasks: prisma.task.findMany as unknown as ReturnType<typeof vi.fn>,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.ctx.mockResolvedValue(ctx() as never);
  mocks.rollups.mockResolvedValue({
    stories: new Map([["s1", { computed: "Todo", override: null, effective: "Todo" }]]),
    epics: new Map([["e1", { computed: "InProgress", override: null, effective: "InProgress" }]]),
  } as never);
  mocks.milestones.mockResolvedValue([
    { id: "m1", week: 6, kind: "x", title: "Bug hunt", notes: null, startsOn: new Date("2026-05-04"), endsOn: new Date("2026-05-10") },
  ] as never);
  mocks.tasks.mockResolvedValue([
    { id: "a", status: "Done", epicId: "e1", storyId: "s1", completedAt: new Date("2026-04-21T12:00:00Z") },
    { id: "b", status: "InProgress", epicId: "e1", storyId: "s1", completedAt: null },
    { id: "c", status: "Done", epicId: "e1", storyId: null, completedAt: new Date("2026-04-02T12:00:00Z") },
  ]);
});

describe("loadPartnerProgress", () => {
  it("returns counts, rollups, sprints, milestones and the this-week cards", async () => {
    const p = await loadPartnerProgress("p1", [{ id: "e1", stories: [{ id: "s1" }] }]);
    expect(p!.counts.epics.e1).toEqual({ done: 2, total: 3 });
    expect(p!.counts.stories.s1).toEqual({ done: 1, total: 2 });
    expect(p!.rollups.epics.e1!.effective).toBe("InProgress");
    expect(p!.sprints.map((s) => s.number)).toEqual([3, 4]);
    expect(p!.milestoneTermCode).toBe("26S");
    expect(p!.thisWeek).toEqual({
      finished: 1,
      inProgress: 1,
      nextMilestone: { title: "Bug hunt", week: 6, startsOn: d("2026-05-04") },
    });
  });

  it("selects no names, titles or dates a partner should not see", async () => {
    await loadPartnerProgress("p1", []);
    const select = (mocks.tasks.mock.calls[0]![0] as { select: Record<string, boolean> }).select;
    expect(Object.keys(select).sort()).toEqual(["completedAt", "epicId", "id", "status", "storyId"]);
  });

  it("is null for boards other than a standard project", async () => {
    mocks.ctx.mockResolvedValue(ctx({ kind: "EducationBoard" }) as never);
    expect(await loadPartnerProgress("p1", [])).toBeNull();
    mocks.ctx.mockResolvedValue(null);
    expect(await loadPartnerProgress("p1", [])).toBeNull();
  });
});
