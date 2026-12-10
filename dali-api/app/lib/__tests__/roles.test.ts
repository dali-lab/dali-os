import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import {
  hasCycleAccess,
  isCycleAdmin,
  isInstructor,
  isStaff,
  canViewForms,
  canViewStaffing,
  getCoreAccessTermIds,
  isLabMentor,
  isCore,
  isCurrentMember,
  isLabMember,
  isProjectMember,
  currentTermMemberWhere,
  getUserRoles,
  nextTerm,
} from "~/lib/roles";

// Phase 2: roles helpers now query AdminMembership / CoreAssignment /
// DomainLeadAssignment / cycleReviewer / cycleInterviewer (all keyed on
// userId). DALIMember is only used as a presence marker via findUnique.

import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
const mockPrisma = prisma as unknown as {
  dALIMember: { findUnique: ReturnType<typeof vi.fn> };
  adminMembership: { findUnique: ReturnType<typeof vi.fn> };
  coreAssignment: { findFirst: ReturnType<typeof vi.fn> };
  domainLeadAssignment: { findFirst: ReturnType<typeof vi.fn> };
  instructorAssignment: { findFirst: ReturnType<typeof vi.fn> };
  cycleReviewer: { findFirst: ReturnType<typeof vi.fn> };
  cycleInterviewer: { findFirst: ReturnType<typeof vi.fn> };
  applicationCycle: { findUnique: ReturnType<typeof vi.fn> };
  projectAssignment: { findFirst: ReturnType<typeof vi.fn> };
  domainEligibility: { findFirst: ReturnType<typeof vi.fn> };
  user: {
    findFirst: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
  };
  term: {
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.ADMIN_USER_IDS;

  (mockPrisma as any).dALIMember = { findUnique: vi.fn() };
  (mockPrisma as any).adminMembership = { findUnique: vi.fn() };
  (mockPrisma as any).coreAssignment = { findFirst: vi.fn() };
  (mockPrisma as any).domainLeadAssignment = { findFirst: vi.fn() };
  (mockPrisma as any).instructorAssignment = { findFirst: vi.fn() };
  (mockPrisma as any).cycleReviewer = { findFirst: vi.fn() };
  (mockPrisma as any).cycleInterviewer = { findFirst: vi.fn() };
  // Default cycle is Standard so the domain-lead blanket grant applies; Core
  // cycle tests override this.
  (mockPrisma as any).applicationCycle = {
    findUnique: vi.fn().mockResolvedValue({ applicants: "Students" }),
  };
  (mockPrisma as any).projectAssignment = { findFirst: vi.fn().mockResolvedValue(null) };
  (mockPrisma as any).domainEligibility = { findFirst: vi.fn().mockResolvedValue(null) };
  (mockPrisma as any).user = {
    findFirst: vi.fn().mockResolvedValue(null),
    findUnique: vi.fn().mockResolvedValue(null),
  };
  (mockPrisma as any).term = {
    findFirst: vi.fn().mockResolvedValue({ id: "term-1", sortKey: 262 }),
    findMany: vi.fn().mockResolvedValue([{ id: "term-1" }]),
  };
});

const CYCLE_ID = "cycle-1";

// Helper — set up the typical "is a lab member" baseline.
function setRoleFlags(opts: { member?: boolean; admin?: boolean; core?: boolean; domainLead?: boolean; instructor?: boolean } = {}) {
  mockPrisma.dALIMember.findUnique.mockResolvedValue(opts.member !== false ? { id: "m1" } : null);
  mockPrisma.adminMembership.findUnique.mockResolvedValue(opts.admin ? { id: "a1" } : null);
  mockPrisma.coreAssignment.findFirst.mockResolvedValue(opts.core ? { id: "c1" } : null);
  mockPrisma.domainLeadAssignment.findFirst.mockResolvedValue(opts.domainLead ? { id: "d1" } : null);
  mockPrisma.instructorAssignment.findFirst.mockResolvedValue(opts.instructor ? { id: "i1" } : null);
}

describe("hasCycleAccess", () => {
  it("returns true for a hiring lead (via ADMIN_USER_IDS)", async () => {
    process.env.ADMIN_USER_IDS = "admin-user";
    setRoleFlags({ member: true });

    const result = await hasCycleAccess("admin-user", CYCLE_ID);

    expect(result).toBe(true);
    expect(mockPrisma.cycleReviewer.findFirst).not.toHaveBeenCalled();
    // getUserRoles probes cycleInterviewer cycle-agnostically for the
    // isInterviewer flag; only the cycle-scoped access probe must be skipped.
    expect(mockPrisma.cycleInterviewer.findFirst).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ applicationCycleId: CYCLE_ID }),
      }),
    );
  });

  it("returns true for a hiring lead (via Core assignment)", async () => {
    setRoleFlags({ member: true, core: true });

    expect(await hasCycleAccess("user-hl", CYCLE_ID)).toBe(true);
    expect(mockPrisma.cycleReviewer.findFirst).not.toHaveBeenCalled();
  });

  it("returns true for a domain lead", async () => {
    setRoleFlags({ member: true, domainLead: true });

    expect(await hasCycleAccess("user-dl", CYCLE_ID)).toBe(true);
    expect(mockPrisma.cycleReviewer.findFirst).not.toHaveBeenCalled();
  });

  it("denies a domain lead on a Core cycle unless they're a reviewer/interviewer", async () => {
    setRoleFlags({ member: true, domainLead: true });
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({ applicants: "LabMembers" });
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    mockPrisma.cycleInterviewer.findFirst.mockResolvedValue(null);

    // Domain-lead status alone no longer grants Core-cycle access — the reviewer
    // probe runs and, finding nothing, denies.
    expect(await hasCycleAccess("user-dl", CYCLE_ID)).toBe(false);
    expect(mockPrisma.cycleReviewer.findFirst).toHaveBeenCalled();
  });

  it("allows a domain lead on a Core cycle when they are also a reviewer", async () => {
    setRoleFlags({ member: true, domainLead: true });
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({ applicants: "LabMembers" });
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue({ id: "cr-core" });
    mockPrisma.cycleInterviewer.findFirst.mockResolvedValue(null);

    expect(await hasCycleAccess("user-dl", CYCLE_ID)).toBe(true);
  });

  it("denies a plain (non-admin) Core member on a Core cycle", async () => {
    setRoleFlags({ member: true, core: true });
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({ applicants: "LabMembers" });
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    mockPrisma.cycleInterviewer.findFirst.mockResolvedValue(null);

    // Core membership no longer grants Core-cycle access — only Admins and
    // assigned reviewers/interviewers.
    expect(await hasCycleAccess("user-core", CYCLE_ID)).toBe(false);
  });

  it("allows an admin on a Core cycle", async () => {
    setRoleFlags({ member: true, admin: true });
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({ applicants: "LabMembers" });

    expect(await hasCycleAccess("user-admin", CYCLE_ID)).toBe(true);
    expect(mockPrisma.cycleReviewer.findFirst).not.toHaveBeenCalled();
  });

  it("returns true for a cycle reviewer", async () => {
    setRoleFlags({ member: true });
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue({ id: "cr-1" });
    mockPrisma.cycleInterviewer.findFirst.mockResolvedValue(null);

    expect(await hasCycleAccess("user-reviewer", CYCLE_ID)).toBe(true);
  });

  it("returns true for a cycle interviewer", async () => {
    setRoleFlags({ member: true });
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    mockPrisma.cycleInterviewer.findFirst.mockResolvedValue({ id: "ci-1" });

    expect(await hasCycleAccess("user-interviewer", CYCLE_ID)).toBe(true);
  });

  it("returns false for a member who is neither lead nor participant", async () => {
    setRoleFlags({ member: true });
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    mockPrisma.cycleInterviewer.findFirst.mockResolvedValue(null);

    expect(await hasCycleAccess("user-nobody", CYCLE_ID)).toBe(false);
  });

  it("returns false for a non-member (no DALIMember record)", async () => {
    setRoleFlags({ member: false });

    const result = await hasCycleAccess("applicant-user", CYCLE_ID);

    expect(result).toBe(false);
    expect(mockPrisma.cycleReviewer.findFirst).not.toHaveBeenCalled();
  });

  it("returns false for a reviewer on a different cycle", async () => {
    setRoleFlags({ member: true });
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    mockPrisma.cycleInterviewer.findFirst.mockResolvedValue(null);

    expect(await hasCycleAccess("user-wrong-cycle", CYCLE_ID)).toBe(false);
  });
});

describe("isCycleAdmin (hiring-lead tier — Admin-only on Core cycles)", () => {
  it("returns true for an admin on any cycle type", async () => {
    setRoleFlags({ member: true, admin: true });
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({ applicants: "LabMembers" });

    expect(await isCycleAdmin("user-admin", CYCLE_ID)).toBe(true);
  });

  it("returns true for a Core member on a Standard/Fellowship cycle", async () => {
    setRoleFlags({ member: true, core: true });
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({ applicants: "Students" });

    expect(await isCycleAdmin("user-core", CYCLE_ID)).toBe(true);
  });

  it("returns false for a non-admin Core member on a Core cycle", async () => {
    setRoleFlags({ member: true, core: true });
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({ applicants: "LabMembers" });

    expect(await isCycleAdmin("user-core", CYCLE_ID)).toBe(false);
  });
});

describe("isInstructor", () => {
  it("returns true with any InstructorAssignment row", async () => {
    setRoleFlags({ instructor: true });
    expect(await isInstructor("user-inst")).toBe(true);
  });

  it("returns false with no InstructorAssignment row", async () => {
    setRoleFlags({ instructor: false });
    expect(await isInstructor("user-x")).toBe(false);
  });
});

describe("isStaff (full-time staff — the AdminMembership.isStaff subset)", () => {
  it("true when the AdminMembership row is flagged isStaff", async () => {
    mockPrisma.adminMembership.findUnique.mockResolvedValue({ isStaff: true });
    expect(await isStaff("u1")).toBe(true);
  });

  it("false for an Admin who is not staff (student-admin)", async () => {
    mockPrisma.adminMembership.findUnique.mockResolvedValue({ isStaff: false });
    expect(await isStaff("u1")).toBe(false);
  });

  it("false when there is no AdminMembership row", async () => {
    mockPrisma.adminMembership.findUnique.mockResolvedValue(null);
    expect(await isStaff("u1")).toBe(false);
  });
});

describe("canViewForms (Core, Admin, or Instructor)", () => {
  it("true for Core", async () => {
    setRoleFlags({ core: true });
    expect(await canViewForms("u")).toBe(true);
  });

  it("true for Admin", async () => {
    setRoleFlags({ admin: true });
    expect(await canViewForms("u")).toBe(true);
  });

  it("true for Instructor (not Core/Admin)", async () => {
    setRoleFlags({ instructor: true });
    expect(await canViewForms("u")).toBe(true);
  });

  it("false for a plain member", async () => {
    setRoleFlags({ member: true });
    expect(await canViewForms("u")).toBe(false);
  });
});

describe("getCoreAccessTermIds", () => {
  it("is the current term only", async () => {
    mockPrisma.term.findFirst.mockResolvedValue({ id: "t-26f", sortKey: 264 });
    expect(await getCoreAccessTermIds()).toEqual(["t-26f"]);
    expect(mockPrisma.term.findMany).not.toHaveBeenCalled();
  });

  it("is empty when there is no current term", async () => {
    mockPrisma.term.findFirst.mockResolvedValue(null);
    expect(await getCoreAccessTermIds()).toEqual([]);
  });
});

describe("getUserRoles Core access by term", () => {
  function coreRowsFor(termIds: string[]) {
    mockPrisma.coreAssignment.findFirst.mockImplementation(
      async ({ where }: { where: { termId: { in: string[] } } }) =>
        where.termId.in.some((t) => termIds.includes(t)) ? { id: "ca" } : null,
    );
  }

  beforeEach(() => {
    mockPrisma.dALIMember.findUnique.mockResolvedValue({ id: "m" });
    mockPrisma.adminMembership.findUnique.mockResolvedValue(null);
    mockPrisma.term.findMany.mockResolvedValue(["t-26s", "t-26x", "t-26f", "t-27w"].map((id) => ({ id })));
    mockPrisma.user.findUnique.mockResolvedValue({ membershipStatus: "Alumni" });
  });

  it("keeps an alum whose last Core row was the Spring handoff out of Core once Summer starts", async () => {
    coreRowsFor(["t-26s"]);
    mockPrisma.term.findFirst.mockResolvedValue({ id: "t-26x", sortKey: 263 });
    const roles = await getUserRoles("ada");
    expect(roles.isCore).toBe(false);
    expect(roles.hasAlumniView).toBe(true);
  });

  it("gives both the outgoing and incoming cohort Core during the Spring handoff", async () => {
    coreRowsFor(["t-26s"]);
    mockPrisma.term.findFirst.mockResolvedValue({ id: "t-26s", sortKey: 262 });
    mockPrisma.user.findUnique.mockResolvedValue({ membershipStatus: "Active" });
    expect((await getUserRoles("ada")).isCore).toBe(true);
  });

  it("gives Core to a member with a row for the current term", async () => {
    coreRowsFor(["t-26s", "t-26x", "t-26f", "t-27w"]);
    mockPrisma.term.findFirst.mockResolvedValue({ id: "t-26f", sortKey: 264 });
    mockPrisma.user.findUnique.mockResolvedValue({ membershipStatus: "Active" });
    expect((await getUserRoles("bo")).isCore).toBe(true);
  });
});

describe("isLabMentor (mentorship area gate)", () => {
  it("true for a current-term P3 ProjectAssignment", async () => {
    mockPrisma.projectAssignment.findFirst.mockResolvedValue({ id: "pa-1" });
    expect(await isLabMentor("u", "term-1")).toBe(true);
  });

  it("true for a current-term DomainLeadAssignment", async () => {
    mockPrisma.domainLeadAssignment.findFirst.mockResolvedValue({ id: "dl-1" });
    expect(await isLabMentor("u", "term-1")).toBe(true);
  });

  it("true for a current-term CoreAssignment", async () => {
    mockPrisma.coreAssignment.findFirst.mockResolvedValue({ id: "c-1" });
    expect(await isLabMentor("u", "term-1")).toBe(true);
  });

  it("true for PM Mentor (PM eligibility P3 + any current-term role)", async () => {
    mockPrisma.domainEligibility.findFirst.mockResolvedValue({ id: "de-1" });
    mockPrisma.user.findFirst.mockResolvedValue({ id: "u" });
    expect(await isLabMentor("u", "term-1")).toBe(true);
  });

  it("false for PM-eligible user with no current-term activity", async () => {
    mockPrisma.domainEligibility.findFirst.mockResolvedValue({ id: "de-1" });
    mockPrisma.user.findFirst.mockResolvedValue(null);
    expect(await isLabMentor("u", "term-1")).toBe(false);
  });

  it("false when user has no mentor-shaped role this term", async () => {
    expect(await isLabMentor("u", "term-1")).toBe(false);
  });

  it("false when termId is unset and there is no current term", async () => {
    mockPrisma.term.findFirst.mockResolvedValueOnce(null);
    expect(await isLabMentor("u")).toBe(false);
  });
});

describe("canViewStaffing (Core or Admin only)", () => {
  it("true for Core", async () => {
    setRoleFlags({ core: true });
    expect(await canViewStaffing("u")).toBe(true);
  });

  it("true for Admin", async () => {
    setRoleFlags({ admin: true });
    expect(await canViewStaffing("u")).toBe(true);
  });

  it("false for Instructor without Core/Admin", async () => {
    setRoleFlags({ instructor: true });
    expect(await canViewStaffing("u")).toBe(false);
  });

  it("false for a plain member", async () => {
    setRoleFlags({ member: true });
    expect(await canViewStaffing("u")).toBe(false);
  });
});

// getPageAccess fans these per-user checks out over dozens of favorite/recent
// pages in one navigation. Passing the shared Request must collapse each to a
// single query — otherwise the sidebar read re-runs identical queries per page,
// which was the dominant navigation-TTFB cost (perf review Aug 2026).
describe("request-scoped memoization", () => {
  const req = () => new Request("http://localhost/x");

  it("isCore runs its queries once across many calls sharing a request", async () => {
    setRoleFlags({ member: true, core: true });
    const r = req();
    await Promise.all(Array.from({ length: 20 }, () => isCore("u", r)));
    expect(mockPrisma.adminMembership.findUnique).toHaveBeenCalledTimes(1);
    expect(mockPrisma.coreAssignment.findFirst).toHaveBeenCalledTimes(1);
  });

  it("isLabMember runs its query once across many calls sharing a request", async () => {
    setRoleFlags({ member: true });
    const r = req();
    await Promise.all(Array.from({ length: 20 }, () => isLabMember("u", r)));
    expect(mockPrisma.dALIMember.findUnique).toHaveBeenCalledTimes(1);
  });

  it("isProjectMember memoizes per (user, project)", async () => {
    setRoleFlags({ member: true });
    const r = req();
    await Promise.all([
      isProjectMember("u", "p1", r),
      isProjectMember("u", "p1", r),
      isProjectMember("u", "p2", r),
    ]);
    expect(mockPrisma.projectAssignment.findFirst).toHaveBeenCalledTimes(2);
  });

  it("without a request each call queries independently", async () => {
    setRoleFlags({ member: true });
    await isLabMember("u");
    await isLabMember("u");
    expect(mockPrisma.dALIMember.findUnique).toHaveBeenCalledTimes(2);
  });
});

describe("isCurrentMember vs isLabMember", () => {
  function setStatus(membershipStatus: "Active" | "Alumni") {
    mockPrisma.cycleInterviewer.findFirst.mockResolvedValue(null);
    mockPrisma.user.findUnique.mockResolvedValue({ membershipStatus });
  }

  it("a current member is both", async () => {
    setRoleFlags();
    setStatus("Active");
    expect(await getUserRoles("u1")).toMatchObject({ isCurrentMember: true, isLabMember: true });
  });

  it("an alum keeps the member row but isn't a current member", async () => {
    setRoleFlags();
    setStatus("Alumni");
    expect(await getUserRoles("u1")).toMatchObject({ isCurrentMember: false, isLabMember: true });
  });

  it("an account with no member row is neither", async () => {
    setRoleFlags({ member: false });
    setStatus("Active");
    expect(await getUserRoles("u1")).toMatchObject({ isCurrentMember: false, isLabMember: false });
  });

  it("an alum who is Core or Admin is a current member, outside the alumni view", async () => {
    for (const role of [{ core: true }, { admin: true }]) {
      setRoleFlags(role);
      setStatus("Alumni");
      expect(await getUserRoles("u1")).toMatchObject({ isCurrentMember: true, isLabMember: true, hasAlumniView: false });
    }
  });

  it("a lab member is current exactly when they have no alumni view", async () => {
    for (const status of ["Active", "Alumni"] as const) {
      for (const role of [{}, { core: true }, { admin: true }]) {
        setRoleFlags(role);
        setStatus(status);
        const r = await getUserRoles("u1");
        expect(r.isCurrentMember).toBe(!r.hasAlumniView);
      }
    }
  });

  it("an alum with withheld elevated roles is not current", async () => {
    setRoleFlags({ admin: true, core: true });
    setStatus("Alumni");
    const r = await runWithoutElevatedRoles(() => getUserRoles("u1"));
    expect(r).toMatchObject({ isCurrentMember: false, hasAlumniView: true });
  });

  it("isCurrentMember is true for an active member without checking Core", async () => {
    mockPrisma.user.findFirst.mockResolvedValue({ membershipStatus: "Active" });
    expect(await isCurrentMember("u1")).toBe(true);
    expect(mockPrisma.user.findFirst).toHaveBeenCalledWith({
      where: { id: "u1", daliMember: { isNot: null } },
      select: { membershipStatus: true },
    });
    expect(mockPrisma.coreAssignment.findFirst).not.toHaveBeenCalled();
  });

  it("isCurrentMember counts an alum only while they are Admin or Core this term", async () => {
    mockPrisma.user.findFirst.mockResolvedValue({ membershipStatus: "Alumni" });
    setRoleFlags();
    expect(await isCurrentMember("u1")).toBe(false);
    expect(mockPrisma.coreAssignment.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", termId: { in: ["term-1"] } },
      select: { id: true },
    });
    setRoleFlags({ core: true });
    expect(await isCurrentMember("u1")).toBe(true);
    setRoleFlags({ admin: true });
    expect(await isCurrentMember("u1")).toBe(true);
  });

  it("isCurrentMember is false with no member row", async () => {
    mockPrisma.user.findFirst.mockResolvedValue(null);
    expect(await isCurrentMember("u1")).toBe(false);
  });

  it("isCurrentMember memoizes per request, separately when elevated roles are withheld", async () => {
    mockPrisma.user.findFirst.mockResolvedValue({ membershipStatus: "Alumni" });
    setRoleFlags({ admin: true });
    const r = new Request("http://localhost/x");
    await Promise.all(Array.from({ length: 5 }, () => isCurrentMember("u1", r)));
    expect(mockPrisma.user.findFirst).toHaveBeenCalledTimes(1);
    expect(await isCurrentMember("u1", r)).toBe(true);
    expect(await runWithoutElevatedRoles(() => isCurrentMember("u1", r))).toBe(false);
  });
});

describe("getUserRoles — hasAlumniView (the alumni experience)", () => {
  function setAlumniStatus() {
    mockPrisma.cycleInterviewer.findFirst.mockResolvedValue(null);
    mockPrisma.user.findUnique.mockResolvedValue({ membershipStatus: "Alumni" });
  }

  it("true for a plain graduated member", async () => {
    setRoleFlags();
    setAlumniStatus();
    expect((await getUserRoles("u1")).hasAlumniView).toBe(true);
  });

  it("suppressed for an alum who is Admin — they keep the member view", async () => {
    setRoleFlags({ admin: true });
    setAlumniStatus();
    expect((await getUserRoles("u1")).hasAlumniView).toBe(false);
  });

  it("suppressed for an alum with a current-cycle Core assignment", async () => {
    setRoleFlags({ core: true });
    setAlumniStatus();
    expect((await getUserRoles("u1")).hasAlumniView).toBe(false);
  });

  it("suppressed for an alum who is admin via ADMIN_USER_IDS", async () => {
    process.env.ADMIN_USER_IDS = "u1";
    setRoleFlags();
    setAlumniStatus();
    expect((await getUserRoles("u1")).hasAlumniView).toBe(false);
  });

  it("not suppressed by lesser authority (domain lead, instructor)", async () => {
    setRoleFlags({ domainLead: true, instructor: true });
    setAlumniStatus();
    expect((await getUserRoles("u1")).hasAlumniView).toBe(true);
  });

  it("false for an active member regardless of authority", async () => {
    setRoleFlags();
    mockPrisma.cycleInterviewer.findFirst.mockResolvedValue(null);
    mockPrisma.user.findUnique.mockResolvedValue({ membershipStatus: "Active" });
    expect((await getUserRoles("u1")).hasAlumniView).toBe(false);
  });
});

describe("currentTermMemberWhere (directory + picker scope)", () => {
  it("requires a current membership status alongside the term activity", async () => {
    mockPrisma.term.findFirst.mockResolvedValue({ id: "term-1", sortKey: 262 });

    expect(await currentTermMemberWhere()).toEqual({
      daliMember: { isNot: null },
      membershipStatus: "Active",
      OR: [
        { coreAssignments: { some: { termId: "term-1" } } },
        { projectAssignments: { some: { termId: "term-1" } } },
      ],
    });
  });

  it("still excludes alumni when there is no current term to scope by", async () => {
    mockPrisma.term.findFirst.mockResolvedValue(null);

    const where = await currentTermMemberWhere();
    expect(where).toEqual({
      daliMember: { isNot: null },
      membershipStatus: "Active",
    });
  });
});

describe("nextTerm", () => {
  it("asks for the first term starting after now, soonest first, with no roll-forward", async () => {
    const now = new Date("2026-12-04T12:00:00Z");
    mockPrisma.term.findFirst.mockResolvedValue({ id: "t27w", code: "27W" });

    expect(await nextTerm(now)).toEqual({ id: "t27w", code: "27W" });
    expect(mockPrisma.term.findFirst).toHaveBeenCalledWith({
      where: { startDate: { gt: now } },
      orderBy: { sortKey: "asc" },
    });
  });

  it("is null when no term has been set up after now", async () => {
    mockPrisma.term.findFirst.mockResolvedValue(null);
    expect(await nextTerm()).toBeNull();
  });
});
