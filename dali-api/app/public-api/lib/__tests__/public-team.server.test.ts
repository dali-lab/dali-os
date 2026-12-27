import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { user: { findMany: vi.fn() } } }));

import { prisma } from "~/lib/db.server";
import { listPublicTeam } from "~/public-api/lib/public-team.server";

const mockPrisma = prisma as unknown as {
  user: { findMany: ReturnType<typeof vi.fn> };
};

const term = (code: string, sortKey: number) => ({ code, sortKey });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("listPublicTeam query shape", () => {
  it("scopes to staffed members and staff, ignoring backfilled history", async () => {
    mockPrisma.user.findMany.mockResolvedValue([]);
    await listPublicTeam();
    expect(mockPrisma.user.findMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.user.findMany.mock.calls[0][0].where).toEqual({
      OR: [
        { projectAssignments: { some: { domainId: { not: "domain_legacy" } } } },
        { coreAssignments: { some: { backfilled: false } } },
        { adminMembership: { isStaff: true } },
      ],
    });
  });

  // The point of this test is the *absence* of columns. The User model holds
  // phone numbers, birthdays, ethnicity, dietary restrictions, NetIDs, and
  // three email addresses; a careless `select` widening here would publish
  // them to the open internet. Prisma's select is the real control, so assert
  // on it directly rather than only on the mapped output.
  it("selects no sensitive column", async () => {
    mockPrisma.user.findMany.mockResolvedValue([]);
    await listPublicTeam();
    const select = mockPrisma.user.findMany.mock.calls[0][0].select;

    for (const forbidden of [
      "phoneNumber",
      "birthday",
      "ethnicity",
      "dietaryRestrictions",
      "nameOnFile",
      "netId",
      "daliEmail",
      "dartmouthEmail",
      "personalEmail",
      "slackUserId",
      "hometown",
      "handle",
    ]) {
      expect(select, `must not select ${forbidden}`).not.toHaveProperty(forbidden);
    }

    expect(Object.keys(select).sort()).toEqual([
      "adminMembership",
      "classYear",
      "coreAssignments",
      "daliMember",
      "firstName",
      "id",
      "lastName",
      "linkedinUrl",
      "majors",
      "membershipStatus",
      "photoUrl",
      "projectAssignments",
    ]);
    expect(select.adminMembership).toEqual({ select: { isStaff: true } });
    expect(select.membershipStatus).toBe(true);
    expect(select.daliMember).toEqual({ select: { id: true } });
  });
});

describe("listPublicTeam mapping", () => {
  it("derives roles, terms, and the headline role from assignments", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u1",
        firstName: "Ada",
        lastName: "Lovelace",
        classYear: 2027,
        majors: ["Computer Science", "Studio Art"],
        photoUrl: "uploads/avatars/u1.webp",
        linkedinUrl: "https://linkedin.com/in/ada",
        projectAssignments: [
          { domain: { displayName: "Fullstack Dev" }, term: term("25F", 20254) },
          // Same domain in an earlier term must not duplicate the role.
          { domain: { displayName: "Fullstack Dev" }, term: term("25S", 20252) },
          { domain: { displayName: "UI/UX" }, term: term("24F", 20244) },
        ],
        coreAssignments: [],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m.name).toBe("Ada Lovelace");
    expect(m.year).toBe("2027");
    expect(m.majorMinor).toBe("Computer Science, Studio Art");
    // Most recent term first.
    expect(m.roles).toEqual(["Fullstack Dev", "UI/UX"]);
    expect(m.role).toBe("Fullstack Dev");
    expect(m.currentRole).toBe("Fullstack Dev");
    // Chronological, deduped.
    expect(m.termsInDali).toEqual(["24F", "25S", "25F"]);
    expect(m.profileImage).toBe("/api/media?key=uploads%2Favatars%2Fu1.webp");
  });

  it("never shows Legacy as a role, but counts its terms", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u3",
        firstName: "Ada",
        lastName: "Lovelace",
        classYear: 2027,
        majors: [],
        photoUrl: null,
        linkedinUrl: null,
        projectAssignments: [
          {
            domainId: "domain_legacy",
            domain: { displayName: "Legacy" },
            term: term("26W", 20261),
          },
          {
            domainId: "d1",
            domain: { displayName: "UI/UX" },
            term: term("25F", 20254),
          },
        ],
        coreAssignments: [],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m.roles).toEqual(["UI/UX"]);
    expect(m.hiredRoles).toEqual(["UI/UX"]);
    expect(m.role).toBe("UI/UX");
    expect(m.currentRole).toBe("UI/UX");
    expect(m.termsInDali).toEqual(["25F", "26W"]);
  });

  it("lets a Core title outrank a domain as the headline role", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u2",
        firstName: "Grace",
        lastName: "Hopper",
        classYear: null,
        majors: [],
        photoUrl: null,
        linkedinUrl: null,
        projectAssignments: [
          { domain: { displayName: "Data Science" }, term: term("26W", 20261) },
        ],
        coreAssignments: [{ leadTitle: "Education Lead", term: term("26W", 20261) }],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m.coreRoleNames).toEqual(["Education Lead"]);
    expect(m.currentRole).toBe("Education Lead");
    expect(m.roles).toEqual(["Data Science", "Core"]);
  });

  it("renders a member with no assignments or profile fields without blowing up", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u3",
        firstName: "New",
        lastName: "Member",
        classYear: null,
        majors: [],
        photoUrl: null,
        linkedinUrl: null,
        projectAssignments: [],
        coreAssignments: [],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m).toMatchObject({
      role: "",
      roles: [],
      year: "",
      majorMinor: "",
      currentRole: "",
      termsInDali: [],
      profileImage: "",
      linkedinUrl: "",
    });
  });

  it("ignores Core rows with no title", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u4",
        firstName: "A",
        lastName: "B",
        classYear: null,
        majors: [],
        photoUrl: null,
        linkedinUrl: null,
        projectAssignments: [],
        coreAssignments: [{ leadTitle: null, term: term("26W", 20261) }],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m.coreRoleNames).toEqual([]);
    expect(m.roles).toEqual(["Core"]);
    expect(m.termsInDali).toEqual(["26W"]);
  });

  it("lists a term once however many assignments of any kind fall in it", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u5",
        firstName: "Ada",
        lastName: "Lovelace",
        classYear: 2026,
        majors: [],
        photoUrl: null,
        linkedinUrl: null,
        projectAssignments: [
          { domainId: "d-data", domain: { displayName: "Data Dev" }, term: term("26S", 20262) },
          { domainId: "domain_core_system", domain: { displayName: "Core" }, term: term("26S", 20262) },
          { domainId: "domain_legacy", domain: { displayName: "Legacy" }, term: term("24S", 20242) },
        ],
        coreAssignments: [
          { leadTitle: null, term: term("24S", 20242) },
          { leadTitle: "Infrastructure Lead", term: term("26S", 20262) },
          { leadTitle: "Dev Lead", term: term("26S", 20262) },
        ],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m.termsInDali).toEqual(["24S", "26S"]);
  });

  it("shows Core once, by its most recent term, with a same-term domain first", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u6",
        firstName: "Ada",
        lastName: "Lovelace",
        classYear: 2026,
        majors: [],
        photoUrl: null,
        linkedinUrl: null,
        projectAssignments: [
          { domainId: "d-ux", domain: { displayName: "UI/UX" }, term: term("24F", 20244) },
          { domainId: "d-data", domain: { displayName: "Data Dev" }, term: term("26S", 20262) },
        ],
        coreAssignments: [
          { leadTitle: null, term: term("25F", 20254) },
          { leadTitle: null, term: term("26S", 20262) },
          { leadTitle: null, term: term("23S", 20232) },
        ],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m.roles).toEqual(["Data Dev", "Core", "UI/UX"]);
    expect(m.hiredRoles).toEqual(m.roles);
    expect(m.role).toBe("Data Dev");
    expect(m.currentRole).toBe("Data Dev");
  });

  it("gives payroll-imported Core history the Core badge too", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u7",
        firstName: "Grace",
        lastName: "Hopper",
        classYear: 2024,
        majors: [],
        photoUrl: null,
        linkedinUrl: null,
        projectAssignments: [
          { domainId: "d-dev", domain: { displayName: "Fullstack Dev" }, term: term("22F", 20224) },
        ],
        coreAssignments: [{ leadTitle: null, backfilled: true, term: term("23W", 20231) }],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m.roles).toEqual(["Core", "Fullstack Dev"]);
    expect(m.currentRole).toBe("Core");
  });

  it("shows staff as Staff and nothing else", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u8",
        firstName: "Ada",
        lastName: "Lovelace",
        classYear: null,
        majors: [],
        photoUrl: null,
        linkedinUrl: null,
        adminMembership: { isStaff: true },
        projectAssignments: [
          { domainId: "d-ux", domain: { displayName: "UI/UX" }, term: term("25F", 20254) },
        ],
        coreAssignments: [{ leadTitle: "Director", term: term("26W", 20261) }],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m.roles).toEqual(["Staff"]);
    expect(m.hiredRoles).toEqual(["Staff"]);
    expect(m.role).toBe("Staff");
    expect(m.currentRole).toBe("Staff");
    expect(m.coreRoleNames).toEqual([]);
    expect(m.termsInDali).toEqual(["25F", "26W"]);
  });

  it("keeps assignment roles for an admin who is not staff", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u9",
        firstName: "Grace",
        lastName: "Hopper",
        classYear: 2026,
        majors: [],
        photoUrl: null,
        linkedinUrl: null,
        adminMembership: { isStaff: false },
        projectAssignments: [
          { domainId: "d-ux", domain: { displayName: "UI/UX" }, term: term("25F", 20254) },
        ],
        coreAssignments: [{ leadTitle: "Dev Lead", term: term("26W", 20261) }],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m.roles).toEqual(["Core", "UI/UX"]);
    expect(m.coreRoleNames).toEqual(["Dev Lead"]);
    expect(m.currentRole).toBe("Dev Lead");
  });

  it("lists staff with no assignments as Staff", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u10",
        firstName: "Ada",
        lastName: "Lovelace",
        classYear: null,
        majors: [],
        photoUrl: null,
        linkedinUrl: null,
        adminMembership: { isStaff: true },
        projectAssignments: [],
        coreAssignments: [],
      },
    ]);

    const [m] = await listPublicTeam();
    expect(m).toMatchObject({
      role: "Staff",
      roles: ["Staff"],
      currentRole: "Staff",
      coreRoleNames: [],
      termsInDali: [],
    });
  });
});

describe("listPublicTeam ordering", () => {
  const person = (
    id: string,
    opts: { staff?: boolean; status?: "Active" | "Alumni"; terms?: number[] },
  ) => ({
    id,
    firstName: id,
    lastName: id,
    classYear: null,
    majors: [],
    photoUrl: null,
    linkedinUrl: null,
    adminMembership: opts.staff ? { isStaff: true } : null,
    daliMember: opts.status ? { id: `m-${id}` } : null,
    membershipStatus: opts.status ?? "Active",
    projectAssignments: (opts.terms ?? []).map((k) => ({
      domainId: "d-ux",
      domain: { displayName: "UI/UX" },
      term: term(String(k), k),
    })),
    coreAssignments: [],
  });

  it("puts staff first, then active members, then alumni", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      person("alum", { status: "Alumni", terms: [20244] }),
      person("active-a", { status: "Active", terms: [20261] }),
      person("staff", { staff: true, status: "Alumni" }),
      person("active-b", { status: "Active", terms: [20254] }),
      person("no-record", { terms: [20232] }),
    ]);

    const ids = (await listPublicTeam()).map((m) => m.id);
    expect(ids).toEqual(["staff", "active-a", "active-b", "alum", "no-record"]);
  });

  it("keeps name order within staff and active members", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      person("a-active", { status: "Active", terms: [20231] }),
      person("b-active", { status: "Active", terms: [20261] }),
      person("c-staff", { staff: true }),
      person("d-staff", { staff: true, terms: [20261] }),
    ]);

    const ids = (await listPublicTeam()).map((m) => m.id);
    expect(ids).toEqual(["c-staff", "d-staff", "a-active", "b-active"]);
  });

  it("orders alumni by most recent term, then by name", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      person("a-old", { status: "Alumni", terms: [20221] }),
      person("b-recent", { status: "Alumni", terms: [20221, 20254] }),
      person("c-recent", { status: "Alumni", terms: [20254] }),
      person("d-mid", { status: "Alumni", terms: [20241] }),
    ]);

    const ids = (await listPublicTeam()).map((m) => m.id);
    expect(ids).toEqual(["b-recent", "c-recent", "d-mid", "a-old"]);
  });
});
