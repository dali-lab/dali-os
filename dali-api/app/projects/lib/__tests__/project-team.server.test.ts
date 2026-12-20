import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    project: { findUnique: vi.fn() },
    projectAssignment: { findMany: vi.fn() },
    externalMentor: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/lib/core-members.server", () => ({ listActiveCoreMembers: vi.fn() }));
vi.mock("~/projects/lib/education-board.server", () => ({ currentTermInstructorIds: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { listActiveCoreMembers } from "~/lib/core-members.server";
import { currentTermInstructorIds } from "~/projects/lib/education-board.server";
import { offTeamUserIds, resolveProjectTeam } from "~/projects/lib/project-team.server";

const db = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  projectAssignment: { findMany: ReturnType<typeof vi.fn> };
  externalMentor: { findMany: ReturnType<typeof vi.fn> };
};
const mockTerm = currentTerm as unknown as ReturnType<typeof vi.fn>;
const mockInstructors = currentTermInstructorIds as unknown as ReturnType<typeof vi.fn>;
const mockCore = listActiveCoreMembers as unknown as ReturnType<typeof vi.fn>;

const assignment = (userId: string, termId: string, sortKey: number, domainId = `d-${userId}`) => ({
  userId,
  domainId,
  termId,
  term: { sortKey },
});

beforeEach(() => {
  vi.clearAllMocks();
  db.project.findUnique.mockResolvedValue({ kind: "Standard" });
  db.externalMentor.findMany.mockResolvedValue([]);
  mockTerm.mockResolvedValue({ id: "t2" });
});

describe("resolveProjectTeam", () => {
  it("Standard: the current term's staffing", async () => {
    db.projectAssignment.findMany.mockResolvedValue([assignment("u1", "t2", 2), assignment("u2", "t1", 1)]);
    const team = await resolveProjectTeam("p1");
    expect(team).toEqual({
      kind: "Standard",
      memberIds: new Set(["u1"]),
      domainByUserId: new Map([["u1", "d-u1"]]),
      source: "term",
    });
  });

  it("Standard: a member's first staffed domain wins", async () => {
    db.projectAssignment.findMany.mockResolvedValue([assignment("u1", "t2", 2, "design"), assignment("u1", "t2", 2, "dev")]);
    expect((await resolveProjectTeam("p1")).domainByUserId?.get("u1")).toBe("design");
  });

  it("Standard: falls back to the most recently staffed term when the current one is empty", async () => {
    db.projectAssignment.findMany.mockResolvedValue([assignment("u2", "t1", 1), assignment("u3", "t0", 0)]);
    const team = await resolveProjectTeam("p1");
    expect(team).toEqual({
      kind: "Standard",
      memberIds: new Set(["u2"]),
      domainByUserId: new Map([["u2", "d-u2"]]),
      source: "latest-term",
    });
  });

  it("Standard: includes external mentors of the staffed term", async () => {
    db.projectAssignment.findMany.mockResolvedValue([assignment("u1", "t2", 2)]);
    db.externalMentor.findMany.mockResolvedValue([{ userId: "m1" }]);
    const team = await resolveProjectTeam("p1");
    expect(team.memberIds).toEqual(new Set(["u1", "m1"]));
    expect(db.externalMentor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId: "p1", staffingCycle: { termId: "t2" } } }),
    );
  });

  it("Standard: an unstaffed project has an empty team", async () => {
    db.projectAssignment.findMany.mockResolvedValue([]);
    const team = await resolveProjectTeam("p1");
    expect(team.memberIds.size).toBe(0);
  });

  it("CoreBoard: the active Core members", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "CoreBoard" });
    mockCore.mockResolvedValue([{ userId: "c1", name: "A" }, { userId: "c2", name: "B" }]);
    const request = new Request("https://example.test");
    const team = await resolveProjectTeam("core", { request });
    expect(team).toEqual({ kind: "CoreBoard", memberIds: new Set(["c1", "c2"]), source: "core" });
    expect(mockCore).toHaveBeenCalledWith(request);
    expect(db.projectAssignment.findMany).not.toHaveBeenCalled();
  });

  it("AlumniOutreach: the active Core members, like the Core board", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "AlumniOutreach" });
    mockCore.mockResolvedValue([{ userId: "c1", name: "A" }]);
    const team = await resolveProjectTeam("alumni");
    expect(team).toEqual({ kind: "AlumniOutreach", memberIds: new Set(["c1"]), source: "core" });
    expect(db.projectAssignment.findMany).not.toHaveBeenCalled();
  });

  it("EducationBoard: current-term instructors plus active Core members, deduplicated", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "EducationBoard" });
    mockInstructors.mockResolvedValue(new Set(["i1", "c1"]));
    mockCore.mockResolvedValue([{ userId: "c1" }, { userId: "c2" }]);
    const team = await resolveProjectTeam("edu");
    expect(team).toEqual({ kind: "EducationBoard", memberIds: new Set(["i1", "c1", "c2"]), source: "education" });
    expect(db.projectAssignment.findMany).not.toHaveBeenCalled();
  });

  it("EducationBoard: excludes past-term instructors (only the resolver's current-term set counts)", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "EducationBoard" });
    mockInstructors.mockResolvedValue(new Set());
    mockCore.mockResolvedValue([{ userId: "c1" }]);
    expect((await resolveProjectTeam("edu")).memberIds).toEqual(new Set(["c1"]));
  });

  it("an unknown kind has an empty team", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "Mystery" });
    expect(await resolveProjectTeam("x")).toEqual({ kind: "Mystery", memberIds: new Set(), source: "none" });
  });

  it("a missing project is treated as Standard with no one on it", async () => {
    db.project.findUnique.mockResolvedValue(null);
    db.projectAssignment.findMany.mockResolvedValue([]);
    expect((await resolveProjectTeam("nope")).memberIds.size).toBe(0);
  });
});

describe("offTeamUserIds", () => {
  it("returns the ids that are not on the team, in order", async () => {
    db.projectAssignment.findMany.mockResolvedValue([assignment("u1", "t2", 2)]);
    expect(await offTeamUserIds("p1", ["x", "u1", "y"])).toEqual(["x", "y"]);
  });

  it("returns nothing when everyone is on the team", async () => {
    db.projectAssignment.findMany.mockResolvedValue([assignment("u1", "t2", 2)]);
    expect(await offTeamUserIds("p1", ["u1"])).toEqual([]);
  });

  it("accepts anyone when the board has no team rule", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "Mystery" });
    expect(await offTeamUserIds("p1", ["anyone"])).toEqual([]);
  });

  it("skips the team lookup for an empty list", async () => {
    expect(await offTeamUserIds("p1", [])).toEqual([]);
    expect(db.project.findUnique).not.toHaveBeenCalled();
  });

  it("passes the request to the team lookup", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "CoreBoard" });
    mockCore.mockResolvedValue([{ userId: "c1" }]);
    const request = new Request("http://x");
    expect(await offTeamUserIds("p1", ["c1", "u9"], { request })).toEqual(["u9"]);
    expect(mockCore).toHaveBeenCalledWith(request);
  });
});
