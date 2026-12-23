import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    project: { findUnique: vi.fn() },
    projectAssignment: { findMany: vi.fn() },
    externalMentor: { findMany: vi.fn() },
    adminMembership: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(), getAdminUserIdsFromEnv: vi.fn(() => []) }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (v: string | null) => (v ? `signed:${v}` : null)) }));
vi.mock("~/lib/core-members.server", () => ({ listActiveCoreMembers: vi.fn() }));
vi.mock("~/projects/lib/education-board.server", () => ({ currentTermInstructorIds: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm, getAdminUserIdsFromEnv } from "~/lib/roles";
import { listActiveCoreMembers } from "~/lib/core-members.server";
import { currentTermInstructorIds } from "~/projects/lib/education-board.server";
import {
  assertOwnerOnTeam,
  ownerIfOnTeam,
  OffTeamError,
  offTeamUserIds,
  personSummary,
  resolveProjectTeam,
  teamPeople,
} from "~/projects/lib/project-team.server";

const db = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  projectAssignment: { findMany: ReturnType<typeof vi.fn> };
  externalMentor: { findMany: ReturnType<typeof vi.fn> };
  adminMembership: { findMany: ReturnType<typeof vi.fn> };
  user: { findMany: ReturnType<typeof vi.fn> };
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
  db.adminMembership.findMany.mockResolvedValue([]);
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

  it("Standard: an unstaffed project has no team rule", async () => {
    db.projectAssignment.findMany.mockResolvedValue([]);
    const team = await resolveProjectTeam("p1");
    expect(team.memberIds.size).toBe(0);
    expect(team.source).toBe("none");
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

  it("CoreBoard and AlumniOutreach count admins from the table and the environment as team", async () => {
    mockCore.mockResolvedValue([{ userId: "c1" }]);
    db.adminMembership.findMany.mockResolvedValue([{ userId: "a1" }]);
    vi.mocked(getAdminUserIdsFromEnv).mockReturnValue(["a2"]);
    for (const kind of ["CoreBoard", "AlumniOutreach", "EducationBoard"]) {
      db.project.findUnique.mockResolvedValue({ kind });
      mockInstructors.mockResolvedValue(new Set());
      expect((await resolveProjectTeam("x")).memberIds).toEqual(new Set(["c1", "a1", "a2"]));
    }
    vi.mocked(getAdminUserIdsFromEnv).mockReturnValue([]);
  });

  it("an unknown kind has an empty team", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "Mystery" });
    expect(await resolveProjectTeam("x")).toEqual({ kind: "Mystery", memberIds: new Set(), source: "none" });
  });

  it("a missing project is treated as Standard with no one on it", async () => {
    db.project.findUnique.mockResolvedValue(null);
    db.projectAssignment.findMany.mockResolvedValue([]);
    expect(await resolveProjectTeam("nope")).toMatchObject({ kind: "Standard", source: "none" });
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

  it("accepts anyone on a Standard project nobody is staffed on", async () => {
    db.projectAssignment.findMany.mockResolvedValue([]);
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

describe("assertOwnerOnTeam", () => {
  beforeEach(() => {
    db.projectAssignment.findMany.mockResolvedValue([assignment("u1", "t2", 2)]);
  });

  it("accepts a team member and an empty owner", async () => {
    await expect(assertOwnerOnTeam("p1", "u1")).resolves.toBeUndefined();
    await expect(assertOwnerOnTeam("p1", null)).resolves.toBeUndefined();
    await expect(assertOwnerOnTeam("p1", undefined)).resolves.toBeUndefined();
  });

  it("rejects an owner off the team with the owner message", async () => {
    const err = await assertOwnerOnTeam("p1", "x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OffTeamError);
    expect(err).toMatchObject({ role: "owner", status: 400, message: "Owner must be on the project team." });
  });

  it("skips the team check when the owner is not changing", async () => {
    await expect(assertOwnerOnTeam("p1", "x", { currentOwnerId: "x" })).resolves.toBeUndefined();
    expect(db.project.findUnique).not.toHaveBeenCalled();
  });
});

describe("ownerIfOnTeam", () => {
  beforeEach(() => {
    db.projectAssignment.findMany.mockResolvedValue([assignment("u1", "t2", 2)]);
  });

  it("returns the user when they are on the team", async () => {
    expect(await ownerIfOnTeam("p1", "u1")).toBe("u1");
  });

  it("returns null when they are off the team", async () => {
    expect(await ownerIfOnTeam("p1", "x")).toBeNull();
  });
});

describe("OffTeamError", () => {
  it("names assignees for the assignee role", () => {
    expect(new OffTeamError("assignee").message).toBe("Assignees must be on the project team.");
  });
});

describe("personSummary and teamPeople", () => {
  it("shapes a user with a signed photo, and null for no user", async () => {
    expect(await personSummary({ id: "u1", firstName: "Ada", lastName: "Lovelace", photoUrl: "a.png" })).toEqual({
      id: "u1",
      name: "Ada Lovelace",
      image: "signed:a.png",
    });
    expect(await personSummary(null)).toBeNull();
  });

  it("loads the given people sorted by name, and skips the query for none", async () => {
    db.user.findMany.mockResolvedValue([
      { id: "u2", firstName: "Zed", lastName: null, photoUrl: null },
      { id: "u1", firstName: "Ada", lastName: "Lovelace", photoUrl: null },
    ]);
    expect(await teamPeople(new Set(["u1", "u2"]))).toEqual([
      { id: "u1", name: "Ada Lovelace", image: null },
      { id: "u2", name: "Zed", image: null },
    ]);
    expect(db.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["u1", "u2"] } } }));
    db.user.findMany.mockClear();
    expect(await teamPeople([])).toEqual([]);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});
