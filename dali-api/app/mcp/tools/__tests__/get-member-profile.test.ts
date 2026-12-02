import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/photo", () => ({
  resolvePhotoUrl: vi.fn().mockResolvedValue("https://cdn.example.com/photo.jpg"),
}));
vi.mock("~/members/lib/achievements.server", () => ({
  achievementsForMember: vi.fn().mockResolvedValue([
    { key: "onboarded", title: "First Light", description: "Joined the lab.", earned: true },
  ]),
}));
vi.mock("~/education/lib/engagement.server", () => ({
  getEducationProfile: vi.fn().mockResolvedValue({
    attended: [],
    taught: [],
    ceCredits: [],
  }),
}));
vi.mock("~/lib/roles", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/lib/roles")>();
  return {
    ...actual,
    isAdminViaEnv: vi.fn().mockReturnValue(false),
    isCore: vi.fn().mockResolvedValue(false),
  };
});

import { prisma } from "~/lib/db.server";
import { getEducationProfile } from "~/education/lib/engagement.server";
import { isCore } from "~/lib/roles";
import {
  runGetMemberProfile,
  GET_MEMBER_PROFILE_TOOL,
  MemberNotFoundError,
} from "~/mcp/tools/get-member-profile";
import { validateInput, type JsonSchema } from "~/lib/mcp-input";

const mockPrisma = prisma as unknown as {
  user: { findUnique: ReturnType<typeof vi.fn> };
  term: { findFirst: ReturnType<typeof vi.fn> };
  projectAssignment: { findMany: ReturnType<typeof vi.fn> };
  coreAssignment: { findMany: ReturnType<typeof vi.fn> };
};

const BASE_USER = {
  id: "u-target",
  firstName: "Grace",
  lastName: "Hopper",
  daliEmail: "grace@dali.dartmouth.edu",
  dartmouthEmail: "grace@dartmouth.edu",
  netId: "f099xyz",
  personalEmail: "grace@personal.com",
  classYear: 2027,
  bioDocId: null,
  pronouns: "she/her",
  majors: ["CS"],
  minors: ["Math"],
  hometown: "NYC",
  linkedinUrl: "https://linkedin.com/in/grace",
  githubUsername: "gracehopper",
  personalSite: "https://grace.dev",
  handle: "grace",
  photoUrl: "gs://bucket/grace.jpg",
  timeZone: "America/New_York",
  phoneNumber: "+16035550123",
  birthday: new Date("1906-12-09T00:00:00Z"),
  dietaryRestrictions: "Vegetarian",
  daliMember: { id: "dm-1", createdAt: new Date("2025-09-01T00:00:00Z") },
  adminMembership: null,
  coreAssignments: [],
  domainLeadAssignmentsAsUser: [],
  domainEligibilities: [
    { level: "P2", domain: { id: "d1", displayName: "Fullstack Dev" } },
  ],
  projectAssignments: [
    {
      id: "pa-1",
      level: "P2",
      project: { id: "proj-1", name: "DALI OS", iconEmoji: null },
      domain: { displayName: "Fullstack Dev" },
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.term.findFirst.mockResolvedValue({ id: "term-1", code: "26S" });
  vi.mocked(isCore).mockResolvedValue(false);
});

describe("get_member_profile", () => {
  it("requires mcp:read", () => {
    expect(GET_MEMBER_PROFILE_TOOL.requiredScope).toBe("mcp:read");
  });

  // ── Privacy gates ─────────────────────────────────────────────────────────

  it("includes private fields when caller is the same member (self)", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(BASE_USER);
    const out = await runGetMemberProfile("u-target", { memberId: "u-target" });
    expect(out.personalEmail).toBe("grace@personal.com");
    expect(out.netId).toBe("f099xyz");
    expect(out.phoneNumber).toBe("+16035550123");
    expect(out.timezone).toBe("America/New_York");
    expect(out.dietaryRestrictions).toBe("Vegetarian");
  });

  it("hides private fields when caller ≠ memberId (privacy gate)", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(BASE_USER);
    const out = await runGetMemberProfile("u-other", { memberId: "u-target" });
    expect(out.personalEmail).toBeNull();
    expect(out.netId).toBeNull();
    expect(out.phoneNumber).toBeNull();
    expect(out.timezone).toBeNull();
    expect(out.dietaryRestrictions).toBeNull();
  });

  // ── Public fields ─────────────────────────────────────────────────────────

  it("lists Core among a member's hired domains", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...BASE_USER,
      domainEligibilities: [
        { level: "P2", domain: { id: "d1", displayName: "Fullstack Dev" } },
        { level: "P3", domain: { id: "domain_core_system", displayName: "Core" } },
      ],
    });
    const out = await runGetMemberProfile("u-other", { memberId: "u-target" });
    expect(out.domains.map((d: { name: string }) => d.name)).toEqual(["Fullstack Dev", "Core"]);
  });

  it("returns public profile fields for any authenticated caller", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(BASE_USER);
    const out = await runGetMemberProfile("u-other", { memberId: "u-target" });
    expect(out.daliEmail).toBe("grace@dali.dartmouth.edu");
    expect(out.dartmouthEmail).toBe("grace@dartmouth.edu");
    expect(out.pronouns).toBe("she/her");
    expect(out.classYear).toBe(2027);
    expect(out.majors).toEqual(["CS"]);
    expect(out.minors).toEqual(["Math"]);
    expect(out.hometown).toBe("NYC");
    expect(out.githubUsername).toBe("gracehopper");
    expect(out.linkedinUrl).toBe("https://linkedin.com/in/grace");
    expect(out.handle).toBe("grace");
    expect(out.photoUrl).toBe("https://cdn.example.com/photo.jpg");
    expect(out.tier).toBe("member");
    expect(out.domains[0]).toMatchObject({ name: "Fullstack Dev", eligibility: "P2" });
    expect(out.projectAssignments[0]).toMatchObject({ level: "P2", domain: { name: "Fullstack Dev" } });
    expect(out.achievements).toHaveLength(1);
    expect(out.achievements[0]).toMatchObject({ key: "onboarded", earned: true });
  });

  // ── Education gating ──────────────────────────────────────────────────────

  it("includes education profile when caller is self", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(BASE_USER);
    const out = await runGetMemberProfile("u-target", { memberId: "u-target" });
    expect(out.education).not.toBeNull();
    expect(getEducationProfile).toHaveBeenCalledWith("u-target");
  });

  it("includes education profile when caller is Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.user.findUnique.mockResolvedValue(BASE_USER);
    const out = await runGetMemberProfile("u-core", { memberId: "u-target" });
    expect(out.education).not.toBeNull();
  });

  it("hides education profile for non-Core peer callers", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    mockPrisma.user.findUnique.mockResolvedValue(BASE_USER);
    const out = await runGetMemberProfile("u-other", { memberId: "u-target" });
    expect(out.education).toBeNull();
    expect(getEducationProfile).not.toHaveBeenCalled();
  });

  // ── Error cases ───────────────────────────────────────────────────────────

  // ── History ───────────────────────────────────────────────────────────────

  it("returns every past project and Core role by term to any member when history is asked for", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(BASE_USER);
    mockPrisma.projectAssignment.findMany.mockResolvedValue([
      { level: "P1", term: { code: "22F" }, project: { id: "proj-9", name: "Anivision" }, domain: { displayName: "Design" } },
      { level: "P2", term: { code: "26S" }, project: { id: "proj-1", name: "DALI OS" }, domain: { displayName: "Fullstack Dev" } },
    ]);
    mockPrisma.coreAssignment.findMany.mockResolvedValue([{ leadTitle: "Dev Lead", term: { code: "25F" } }]);

    const out = await runGetMemberProfile("u-other", { memberId: "u-target", history: true });
    expect(out.history).toEqual({
      projects: [
        { termCode: "22F", project: { id: "proj-9", name: "Anivision" }, domain: "Design", level: "P1" },
        { termCode: "26S", project: { id: "proj-1", name: "DALI OS" }, domain: "Fullstack Dev", level: "P2" },
      ],
      core: [{ termCode: "25F", leadTitle: "Dev Lead" }],
    });
    expect(mockPrisma.projectAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "u-target" },
        orderBy: [{ term: { sortKey: "asc" } }, { project: { name: "asc" } }, { id: "asc" }],
      }),
    );
    expect(mockPrisma.coreAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "u-target" },
        orderBy: [{ term: { sortKey: "asc" } }, { leadTitle: "asc" }, { id: "asc" }],
      }),
    );
  });

  it("labels current-term domains with the same display name history uses", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...BASE_USER,
      projectAssignments: [{ ...BASE_USER.projectAssignments[0], domain: { displayName: "Data Dev" } }],
    });
    mockPrisma.projectAssignment.findMany.mockResolvedValue([
      { level: "P2", term: { code: "26S" }, project: { id: "proj-1", name: "DALI OS" }, domain: { displayName: "Data Dev" } },
    ]);
    mockPrisma.coreAssignment.findMany.mockResolvedValue([]);
    const out = await runGetMemberProfile("u-other", { memberId: "u-target", history: true });
    expect(out.projectAssignments[0].domain).toEqual({ name: "Data Dev" });
    expect(out.history!.projects[0].domain).toBe("Data Dev");
    expect(mockPrisma.user.findUnique.mock.calls[0][0].select.projectAssignments.select.domain).toEqual({
      select: { displayName: true },
    });
  });

  it("leaves history out and skips the queries by default", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(BASE_USER);
    const out = await runGetMemberProfile("u-other", { memberId: "u-target" });
    expect(out).not.toHaveProperty("history");
    expect(mockPrisma.projectAssignment.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.coreAssignment.findMany).not.toHaveBeenCalled();
  });

  it("does not read history for a member who doesn't exist", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    await expect(
      runGetMemberProfile("u-other", { memberId: "missing", history: true }),
    ).rejects.toBeInstanceOf(MemberNotFoundError);
    expect(mockPrisma.projectAssignment.findMany).not.toHaveBeenCalled();
  });

  it("rejects a non-boolean history flag via the schema", () => {
    const schema = GET_MEMBER_PROFILE_TOOL.inputSchema as JsonSchema;
    expect(validateInput({ memberId: "u1", history: "yes" }, schema).ok).toBe(false);
    expect(validateInput({ memberId: "u1", history: true }, schema).ok).toBe(true);
  });

  it("throws MemberNotFoundError when no daliMember row exists", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ ...BASE_USER, daliMember: null });
    await expect(
      runGetMemberProfile("u-other", { memberId: "u-target" }),
    ).rejects.toBeInstanceOf(MemberNotFoundError);
  });

  it("throws MemberNotFoundError when user does not exist", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    await expect(
      runGetMemberProfile("u-other", { memberId: "missing" }),
    ).rejects.toBeInstanceOf(MemberNotFoundError);
  });

  it("rejects missing memberId via the schema validator", () => {
    const r = validateInput({}, GET_MEMBER_PROFILE_TOOL.inputSchema as JsonSchema);
    expect(r.ok).toBe(false);
  });
});
