import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import { getUserRoles, isAdmin, isAdminViaEnv, isCore, isStaff } from "~/lib/roles";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  dALIMember: { findUnique: Fn };
  adminMembership: { findUnique: Fn };
  coreAssignment: { findFirst: Fn };
  domainLeadAssignment: { findFirst: Fn };
  instructorAssignment: { findFirst: Fn };
  cycleInterviewer: { findFirst: Fn };
  user: { findUnique: Fn };
  term: { findFirst: Fn; findMany: Fn };
};

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.ADMIN_USER_IDS;
  db.dALIMember.findUnique.mockResolvedValue({ id: "m1" });
  db.adminMembership.findUnique.mockResolvedValue({ id: "a1", isStaff: true });
  db.coreAssignment.findFirst.mockResolvedValue({ id: "c1" });
  db.domainLeadAssignment.findFirst.mockResolvedValue({ id: "d1" });
  db.instructorAssignment.findFirst.mockResolvedValue({ id: "i1" });
  db.cycleInterviewer.findFirst.mockResolvedValue(null);
  db.user.findUnique.mockResolvedValue({ membershipStatus: "Active", serviceAccount: null });
  db.term.findFirst.mockResolvedValue({ id: "t1" });
  db.term.findMany.mockResolvedValue([{ id: "t1" }]);
});

describe("member-only context", () => {
  it("reports every elevated role as false while keeping membership", async () => {
    const full = await getUserRoles("u1");
    expect(full).toMatchObject({ isCore: true, isAdmin: true, isStaff: true, canViewStaffing: true });
    const roles = await runWithoutElevatedRoles(() => getUserRoles("u1"));
    expect(roles).toMatchObject({
      isCurrentMember: true,
      isCore: false,
      isAdmin: false,
      isStaff: false,
      canViewStaffing: false,
      isLabMember: true,
      isDomainLead: false,
      isInstructor: false,
      isInterviewer: false,
      canViewForms: false,
    });
  });

  it("makes isCore, isAdmin, isStaff and the env admin check false, even for an env admin", async () => {
    process.env.ADMIN_USER_IDS = "u1";
    expect(await isCore("u1")).toBe(true);
    expect(await isAdmin("u1")).toBe(true);
    expect(await isStaff("u1")).toBe(true);
    expect(isAdminViaEnv("u1")).toBe(true);
    await runWithoutElevatedRoles(async () => {
      expect(await isCore("u1")).toBe(false);
      expect(await isAdmin("u1")).toBe(false);
      expect(await isStaff("u1")).toBe(false);
      expect(isAdminViaEnv("u1")).toBe(false);
      expect((await getUserRoles("u1")).isCore).toBe(false);
    });
  });

  it("keeps a Core alum an alum while member-only", async () => {
    db.user.findUnique.mockResolvedValue({ membershipStatus: "Alumni", serviceAccount: null });
    expect((await getUserRoles("u1")).hasAlumniView).toBe(false);
    expect((await runWithoutElevatedRoles(() => getUserRoles("u1"))).hasAlumniView).toBe(true);
  });

  it("does not leak into a per-request cache shared with an unrestricted caller", async () => {
    const request = new Request("http://x");
    expect((await runWithoutElevatedRoles(() => getUserRoles("u1", request))).isCore).toBe(false);
    expect((await getUserRoles("u1", request)).isCore).toBe(true);
    expect(await runWithoutElevatedRoles(() => isCore("u1", request))).toBe(false);
    expect(await isCore("u1", request)).toBe(true);
  });
});
