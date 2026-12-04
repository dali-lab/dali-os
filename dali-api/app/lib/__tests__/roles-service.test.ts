import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/projects/lib/education-board.server", () => ({ isCurrentTermInstructor: vi.fn().mockResolvedValue(false) }));

import { prisma } from "~/lib/db.server";
import { canEditProject } from "~/lib/project-access.server";
import { getUserRoles, isAdmin, isCore, isLabMember, isLabMemberOrAlum, isProjectMember } from "~/lib/roles";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  dALIMember: { findUnique: Fn };
  adminMembership: { findUnique: Fn };
  coreAssignment: { findFirst: Fn };
  domainLeadAssignment: { findFirst: Fn };
  instructorAssignment: { findFirst: Fn };
  cycleInterviewer: { findFirst: Fn };
  projectAssignment: { findFirst: Fn };
  project: { findUnique: Fn };
  serviceAccount: { findUnique: Fn };
  user: { findFirst: Fn; findUnique: Fn };
  term: { findFirst: Fn; findMany: Fn };
};

function account(policy: string, over: { projectId?: string | null; disabledAt?: Date | null } = {}) {
  db.serviceAccount.findUnique.mockResolvedValue({ policy, projectId: over.projectId ?? null, disabledAt: over.disabledAt ?? null });
}

beforeEach(() => {
  vi.resetAllMocks();
  db.dALIMember.findUnique.mockResolvedValue(null);
  db.adminMembership.findUnique.mockResolvedValue(null);
  db.coreAssignment.findFirst.mockResolvedValue(null);
  db.domainLeadAssignment.findFirst.mockResolvedValue(null);
  db.instructorAssignment.findFirst.mockResolvedValue(null);
  db.cycleInterviewer.findFirst.mockResolvedValue(null);
  db.projectAssignment.findFirst.mockResolvedValue(null);
  db.project.findUnique.mockResolvedValue({ kind: "Standard" });
  db.user.findFirst.mockResolvedValue(null);
  db.user.findUnique.mockResolvedValue({ membershipStatus: "Active", serviceAccount: null });
  db.term.findFirst.mockResolvedValue(null);
  db.term.findMany.mockResolvedValue([]);
  db.serviceAccount.findUnique.mockResolvedValue(null);
});

describe("service users and the member checks", () => {
  it.each([["member_read"], ["project"]])("%s reads as a lab member and a member-or-alum", async (policy) => {
    account(policy);
    expect(await isLabMember("svc1")).toBe(true);
    expect(await isLabMemberOrAlum("svc1")).toBe(true);
  });

  it("public_site is neither", async () => {
    account("public_site");
    expect(await isLabMember("svc1")).toBe(false);
    expect(await isLabMemberOrAlum("svc1")).toBe(false);
  });

  it("a turned-off account is neither", async () => {
    account("member_read", { disabledAt: new Date() });
    expect(await isLabMember("svc1")).toBe(false);
    expect(await isLabMemberOrAlum("svc1")).toBe(false);
  });

  it("a user with no member row and no service account is neither", async () => {
    expect(await isLabMember("u9")).toBe(false);
    expect(await isLabMemberOrAlum("u9")).toBe(false);
  });

  it("does not look up service accounts for a real member", async () => {
    db.dALIMember.findUnique.mockResolvedValue({ id: "m1" });
    expect(await isLabMemberOrAlum("u1")).toBe(true);
    expect(db.serviceAccount.findUnique).not.toHaveBeenCalled();
  });

  it.each([["member_read"], ["project"], ["public_site"]])("%s is never Core or Admin", async (policy) => {
    account(policy);
    expect(await isCore("svc1")).toBe(false);
    expect(await isAdmin("svc1")).toBe(false);
    const roles = await getUserRoles("svc1");
    expect(roles).toMatchObject({ isCore: false, isAdmin: false, isStaff: false, canViewStaffing: false, canViewForms: false, isDomainLead: false });
  });
});

describe("service users and project access", () => {
  it("is a member of its own project only, and only under the project policy", async () => {
    account("project", { projectId: "p1" });
    expect(await isProjectMember("svc1", "p1")).toBe(true);
    expect(await isProjectMember("svc1", "p2")).toBe(false);
    account("member_read", { projectId: null });
    expect(await isProjectMember("svc1", "p1")).toBe(false);
    account("public_site");
    expect(await isProjectMember("svc1", "p1")).toBe(false);
  });

  it("can edit its own project and no other", async () => {
    account("project", { projectId: "p1" });
    expect(await canEditProject("svc1", "p1")).toBe(true);
    expect(await canEditProject("svc1", "p2")).toBe(false);
  });

  it("a turned-off project account can edit nothing", async () => {
    account("project", { projectId: "p1", disabledAt: new Date() });
    expect(await canEditProject("svc1", "p1")).toBe(false);
  });

  it("a real assignment still counts without a lookup", async () => {
    db.projectAssignment.findFirst.mockResolvedValue({ id: "a1" });
    expect(await isProjectMember("u1", "p1")).toBe(true);
    expect(db.serviceAccount.findUnique).not.toHaveBeenCalled();
  });
});

describe("getUserRoles for a service user", () => {
  it("reads as a member for member_read and project, and carries no other role", async () => {
    db.user.findUnique.mockResolvedValue({ membershipStatus: "Active", serviceAccount: { policy: "project", disabledAt: null } });
    expect(await getUserRoles("svc1")).toMatchObject({ isLabMember: true, isLabMemberOrAlum: true, isAlumni: false, isInterviewer: false });
  });

  it("reads as nothing for public_site and for a turned-off account", async () => {
    db.user.findUnique.mockResolvedValue({ membershipStatus: "Active", serviceAccount: { policy: "public_site", disabledAt: null } });
    expect(await getUserRoles("svc1")).toMatchObject({ isLabMember: false, isLabMemberOrAlum: false });
    db.user.findUnique.mockResolvedValue({ membershipStatus: "Active", serviceAccount: { policy: "member_read", disabledAt: new Date() } });
    expect(await getUserRoles("svc2")).toMatchObject({ isLabMember: false, isLabMemberOrAlum: false });
  });
});
