import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  isProductTrackingOn: vi.fn(),
  loadBoardSprintContext: vi.fn(),
  resolveProjectTeam: vi.fn(),
  loadProjectRollups: vi.fn(),
  listShowOnProjectsMilestones: vi.fn(),
  taskFindMany: vi.fn(),
  meetingFindMany: vi.fn(),
  userFindMany: vi.fn(),
  projectFindUnique: vi.fn(),
  assignmentFindMany: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    task: { findMany: m.taskFindMany },
    scheduledMeeting: { findMany: m.meetingFindMany },
    user: { findMany: m.userFindMany },
    project: { findUnique: m.projectFindUnique },
    projectAssignment: { findMany: m.assignmentFindMany },
  },
}));
vi.mock("../task-sprint.server", () => ({
  isProductTrackingOn: m.isProductTrackingOn,
  loadBoardSprintContext: m.loadBoardSprintContext,
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("../project-team.server", () => ({ resolveProjectTeam: m.resolveProjectTeam }));
vi.mock("../rollup-status.server", () => ({ loadProjectRollups: m.loadProjectRollups }));
vi.mock("~/core/lib/milestones.server", () => ({ listShowOnProjectsMilestones: m.listShowOnProjectsMilestones }));

import { loadProgressBoardData } from "../progress-board.server";

const DAY = 86_400_000;
const termStart = Date.UTC(2026, 8, 21);
const sprint = (n: number) => ({ number: n, startsOn: termStart + (n - 1) * 7 * DAY, endsOn: termStart + n * 7 * DAY - DAY, dueDefault: termStart + n * 7 * DAY - DAY });

const args = {
  projectId: "p1",
  userId: "u1",
  request: new Request("http://x"),
  canEditSettings: true,
  memberDirectory: [{ id: "u1", name: "Ada Lovelace", photoUrl: null }],
};

beforeEach(() => {
  vi.resetAllMocks();
  m.isProductTrackingOn.mockResolvedValue(true);
  m.loadBoardSprintContext.mockResolvedValue({
    projectId: "p1",
    kind: "Standard",
    anchor: "Monday",
    weekday: null,
    meetingId: null,
    todayMs: termStart + 9 * DAY,
    terms: [{ id: "t1", code: "26F", startMs: termStart, endMs: termStart + 70 * DAY, runs: true, sprints: [sprint(1), sprint(2)] }],
  });
  m.resolveProjectTeam.mockResolvedValue({ memberIds: new Set(["u1", "u2"]) });
  m.loadProjectRollups.mockResolvedValue({
    stories: new Map([["s1", { computed: "Todo", override: null, effective: "Todo" }]]),
    epics: new Map(),
  });
  m.listShowOnProjectsMilestones.mockResolvedValue([
    { id: "ms1", week: 4, kind: "Milestone", title: "Demo", notes: null, startsOn: new Date(termStart), endsOn: new Date(termStart + 6 * DAY) },
  ]);
  m.meetingFindMany.mockResolvedValue([{ id: "mt1", title: "Partner sync" }]);
  m.projectFindUnique.mockResolvedValue({ name: "Dalimap" });
  m.assignmentFindMany.mockResolvedValue([
    { termId: "t1", userId: "u1" },
    { termId: "t1", userId: "u2" },
    { termId: "t1", userId: "u2" },
    { termId: "other", userId: "u3" },
  ]);
  m.userFindMany.mockResolvedValue([{ id: "u2", firstName: "Bo", lastName: "Chen", photoUrl: "uploads/bo.png" }]);
  m.taskFindMany.mockResolvedValue([
    { id: "t1", sprintStartsOn: new Date(sprint(2).startsOn), carryCount: 1, carriedAt: null, completedAt: null, dueAtDefault: true, offeringId: null },
  ]);
});

describe("loadProgressBoardData", () => {
  it("returns null without touching the board when the flag is off", async () => {
    m.isProductTrackingOn.mockResolvedValue(false);
    expect(await loadProgressBoardData(args)).toBeNull();
    expect(m.loadBoardSprintContext).not.toHaveBeenCalled();
    expect(m.taskFindMany).not.toHaveBeenCalled();
  });

  it("returns null for a missing board", async () => {
    m.loadBoardSprintContext.mockResolvedValue(null);
    expect(await loadProgressBoardData(args)).toBeNull();
  });

  it("assembles sprints, milestones, team, rollups and task fields for a standard board", async () => {
    const data = (await loadProgressBoardData(args))!;
    expect(data.boardKind).toBe("Standard");
    expect(data.terms.map((t) => t.id)).toEqual(["t1"]);
    expect(data.currentSprintStart).toBe(sprint(2).startsOn);
    expect(data.labMilestones).toEqual([expect.objectContaining({ id: "ms1", termId: "t1", title: "Demo" })]);
    expect(data.members.map((x) => x.name)).toEqual(["Ada Lovelace", "Bo Chen"]);
    expect(data.rollups.stories.s1!.effective).toBe("Todo");
    expect(data.meetingOptions).toEqual([{ id: "mt1", title: "Partner sync" }]);
    expect(data.taskFields.t1).toMatchObject({ sprintStartsOn: sprint(2).startsOn, carryCount: 1, dueAtDefault: true });
    expect(data.canEditSettings).toBe(true);
  });

  it("loads photos for team members outside the directory", async () => {
    const data = (await loadProgressBoardData(args))!;
    expect(data.members).toEqual([
      { id: "u1", name: "Ada Lovelace", photoUrl: null },
      { id: "u2", name: "Bo Chen", photoUrl: "signed:uploads/bo.png" },
    ]);
    expect(m.userFindMany).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({ photoUrl: true }) }));
  });

  it("returns the project name and the distinct team size per shown term code", async () => {
    const data = (await loadProgressBoardData(args))!;
    expect(data.projectName).toBe("Dalimap");
    expect(data.teamSizes).toEqual({ "26F": 2 });
  });

  it("leaves terms without staffing out of teamSizes", async () => {
    m.assignmentFindMany.mockResolvedValue([]);
    expect((await loadProgressBoardData(args))!.teamSizes).toEqual({});
  });

  it("scopes the task query to live tasks on this board and bounds it", async () => {
    await loadProgressBoardData(args);
    expect(m.taskFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId: "p1", archivedAt: null }, take: 1000 }),
    );
  });

  it("skips milestones and rollups on the Core board and asks for the Core meeting", async () => {
    m.loadBoardSprintContext.mockResolvedValue({
      projectId: "core1",
      kind: "CoreBoard",
      anchor: "Monday",
      weekday: null,
      meetingId: null,
      todayMs: termStart + 9 * DAY,
      terms: [{ id: "t1", code: "26F", startMs: termStart, endMs: termStart + 70 * DAY, runs: true, sprints: [sprint(1), sprint(2)] }],
    });
    const data = (await loadProgressBoardData({ ...args, projectId: "core1" }))!;
    expect(data.boardKind).toBe("CoreBoard");
    expect(data.labMilestones).toEqual([]);
    expect(data.rollups).toEqual({ stories: {}, epics: {} });
    expect(m.listShowOnProjectsMilestones).not.toHaveBeenCalled();
    expect(m.loadProjectRollups).not.toHaveBeenCalled();
    expect(m.meetingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ isCoreMeeting: true }) }),
    );
  });
});
