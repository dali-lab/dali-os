import { describe, it, expect, vi, beforeEach } from "vitest";

const prisma = vi.hoisted(() => ({
  dALIMember: { findUnique: vi.fn() },
  onboardingProfileFormBinding: { findFirst: vi.fn() },
  formSubmission: { count: vi.fn() },
  user: { findUnique: vi.fn(), findMany: vi.fn(async () => []) },
  mentorshipWarning: { findMany: vi.fn(async () => []) },
  term: { findMany: vi.fn(async () => []) },
  domain: { findMany: vi.fn() },
  projectAssignment: { findMany: vi.fn(), findFirst: vi.fn() },
  mentorshipPair: { findMany: vi.fn(), groupBy: vi.fn() },
  mentorNote: { count: vi.fn() },
  applicationReview: { count: vi.fn() },
  coreAssignment: { findMany: vi.fn() },
  domainLeadAssignment: { findMany: vi.fn() },
  instructorAssignment: { findMany: vi.fn() },
  technigalaAssignment: { findMany: vi.fn() },
  cECredit: { count: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/lib/core-members.server", () => ({ listActiveCoreMembers: vi.fn(async () => []) }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  redirectToPortalUnlessLabMember: vi.fn(),
  isImpersonating: vi.fn(() => false),
}));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302 })) }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (u: string | null) => u) }));
vi.mock("~/lib/dartmouth-people", () => ({ graduateProgramLabel: vi.fn(() => null) }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn(async () => "tok") }));
vi.mock("~/lib/presence-user.server", () => ({ getPresenceUser: vi.fn(async () => null) }));
vi.mock("~/members/lib/achievements.server", () => ({ achievementsForMember: vi.fn(async () => []) }));
vi.mock("~/projects/lib/member-staffing.server", () => ({ listMemberStaffingForms: vi.fn(async () => []) }));
vi.mock("~/signing/lib/state.server", () => ({ listMySignedDocuments: vi.fn(async () => []) }));
vi.mock("~/lib/pixel-lab-access.server", () => ({ canEnterPixelLab: vi.fn(async () => true) }));
vi.mock("~/lib/roles", () => ({
  canViewForms: vi.fn(async () => false),
  coreRoleLabel: (title: string | null) => title || "Core",
  currentTerm: vi.fn(async () => ({ id: "t1", code: "26F" })),
  getUserRoles: vi.fn(async () => ({ isStaff: false, hasAlumniView: false })),
  instructorRoleLabel: vi.fn(() => "Instructor"),
  isAdmin: vi.fn(async () => false),
  isCore: vi.fn(async () => false),
  isLabMentor: vi.fn(async () => false),
}));
vi.mock("~/lib/groups.server", () => ({ listActiveGroupsForUser: vi.fn(async () => []) }));
vi.mock("~/lib/group-kind", () => ({
  groupKind: vi.fn(() => "custom"),
  orderGroupsForPicker: vi.fn(() => []),
}));
vi.mock("~/admin/lib/eligibility", () => ({ ALLOWED_LEVELS: [], parseLevel: vi.fn() }));
vi.mock("~/admin/lib/eligibility.server", () => ({}));
vi.mock("~/lib/handle.server", () => ({ normalizeHandle: vi.fn() }));
vi.mock("~/wallet/lib/wallet-token.server", () => ({ rotateWalletSecret: vi.fn() }));
vi.mock("~/wallet/lib/wallet-apns.server", () => ({ pushWalletPassUpdate: vi.fn() }));
vi.mock("~/lib/timezone", () => ({ isValidTimezone: vi.fn() }));
vi.mock("~/lib/geocode.server", () => ({ geocodePlace: vi.fn() }));
vi.mock("~/education/lib/ce-credits.server", () => ({ myCeStatus: vi.fn(async () => null) }));
vi.mock("~/members/lib/coffee-chat.server", () => ({
  loadRequestsBetween: vi.fn(async () => ({ coffeeChat: { state: "open" }, resumeReview: { state: "open" }, history: [] })),
  sendCoffeeChatInvite: vi.fn(),
}));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/members/lib/activity-history.server", () => ({ loadActivityHistory: vi.fn(async () => []) }));
vi.mock("~/members/lib/level-up-request.server", () => ({ loadLevelUpRequest: vi.fn(async () => null) }));
vi.mock("~/members/lib/profile-mentorship.server", () => ({
  loadProfileMentorship: vi.fn(async ({ mode }: { mode: string }) => ({ mode, mentors: [], mentees: [], pastMentors: [], pastMentees: [] })),
  hasMentorship: vi.fn(() => true),
}));
vi.mock("~/education/lib/engagement.server", () => ({
  getEducationProfile: vi.fn(async () => ({ attended: [], taught: [], ceCredits: [] })),
}));

import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { canViewForms, getUserRoles, isAdmin, isCore, isLabMentor } from "~/lib/roles";
import { listActiveGroupsForUser } from "~/lib/groups.server";
import { getEducationProfile } from "~/education/lib/engagement.server";
import { myCeStatus } from "~/education/lib/ce-credits.server";
import { canEnterPixelLab } from "~/lib/pixel-lab-access.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { loadLevelUpRequest } from "~/members/lib/level-up-request.server";
import { hasMentorship, loadProfileMentorship } from "~/members/lib/profile-mentorship.server";
import { loadActivityHistory } from "~/members/lib/activity-history.server";
import { loadProfilePage } from "../profile-page.server";

const request = new Request("http://localhost/members/u2");
const ACTIVE = { membershipStatus: "Active", adminMembership: null };
const MEMBER = {
  id: "u2",
  firstName: "Ada",
  lastName: "Lovelace",
  photoUrl: null,
  createdAt: new Date("2026-01-01"),
  daliMember: { onboardedAt: new Date("2026-01-02") },
  dartmouthDepartmentClass: null,
  workExperiences: [],
  domainEligibilities: [],
  birthday: null,
  resumeKey: null,
  openToCoffeeChats: false,
  openToResumeReviews: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", email: "ada@example.edu" } } as never);
  vi.mocked(redirectToPortalUnlessLabMember).mockResolvedValue(null as never);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isAdmin).mockResolvedValue(false);
  vi.mocked(isLabMentor).mockResolvedValue(false);
  vi.mocked(canViewForms).mockResolvedValue(false);
  vi.mocked(getUserRoles).mockResolvedValue({ isStaff: false, hasAlumniView: false } as never);
  prisma.user.findUnique.mockResolvedValue(MEMBER);
  prisma.domain.findMany.mockResolvedValue([]);
  prisma.projectAssignment.findMany.mockResolvedValue([]);
  prisma.projectAssignment.findFirst.mockResolvedValue(null);
  prisma.applicationReview.count.mockResolvedValue(0);
  prisma.coreAssignment.findMany.mockResolvedValue([]);
  prisma.domainLeadAssignment.findMany.mockResolvedValue([]);
  prisma.instructorAssignment.findMany.mockResolvedValue([]);
  prisma.technigalaAssignment.findMany.mockResolvedValue([]);
  prisma.mentorshipPair.findMany.mockResolvedValue([]);
  prisma.mentorNote.count.mockResolvedValue(0);
  prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: null, user: ACTIVE });
  prisma.onboardingProfileFormBinding.findFirst.mockResolvedValue({
    form: { id: "f-profile", name: "Welcome", published: true, publicToken: "form-token", _count: { versions: 1 } },
  });
  prisma.formSubmission.count.mockResolvedValue(0);
});

const run = (targetId = "u2") => loadProfilePage({ request, targetId });

describe("loadProfilePage", () => {
  it("throws a 404 when the member does not exist", async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(run()).rejects.toMatchObject({ status: 404 });
  });

  it("redirects a member who has not finished onboarding away from their own profile", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    const err = await run("u1").catch((e) => e);
    expect(err).toBeInstanceOf(Response);
    expect(err.status).toBe(302);
    expect(err.headers.get("Location")).toBe("/forms/fill/form-token");
  });

  it.each([
    ["an alum", { membershipStatus: "Alumni", adminMembership: null }],
    ["staff", { membershipStatus: "Active", adminMembership: { isStaff: true } }],
  ])("does not send %s to the onboarding form from their own profile", async (_who, user) => {
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: null, user });
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    await expect(run("u1")).resolves.toBeDefined();
    expect(prisma.formSubmission.count).not.toHaveBeenCalled();
  });

  it("does not redirect when the onboarding form was already submitted", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.formSubmission.count.mockResolvedValue(1);
    await expect(run("u1")).resolves.toMatchObject({ isSelf: true });
    expect(prisma.formSubmission.count).toHaveBeenCalledWith({
      where: { userId: "u1", formId: "f-profile" },
    });
  });

  it("does not redirect when no profile form is bound", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.onboardingProfileFormBinding.findFirst.mockResolvedValue(null);
    await expect(run("u1")).resolves.toMatchObject({ isSelf: true });
  });

  it("does not redirect when the bound profile form is closed", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.onboardingProfileFormBinding.findFirst.mockResolvedValue({
      form: { id: "f-profile", name: "Welcome", published: false, publicToken: "form-token", _count: { versions: 1 } },
    });
    await expect(run("u1")).resolves.toMatchObject({ isSelf: true });
  });

  it("does not apply the onboarding gate to someone else's profile", async () => {
    await run();
    expect(prisma.dALIMember.findUnique).not.toHaveBeenCalled();
  });

  it("says whether the member has a lab board, without sending the avatar row", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, pixelAvatar: { userId: "u2" } });
    const withBoard = await run();
    expect(withBoard.hasPixelBoard).toBe(true);
    expect(withBoard.member).not.toHaveProperty("pixelAvatar");
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, pixelAvatar: null });
    expect((await run()).hasPixelBoard).toBe(false);
  });

  const LOOK = { skinTone: "tan", eyeColor: "green", hairColor: "blonde", hairstyle: "wavy", outfit: "dali", bottom: "pants", shoes: "sneakers", face: "default", item: "none", items: ["glasses"] };

  it("sends the member's pixel character to a viewer who can get into the lab", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, pixelAvatar: LOOK });
    const { item: _legacy, ...worn } = LOOK;
    expect((await run()).pixelCharacter).toEqual(worn);
  });

  it("sends no pixel character without one, with an unreadable one, or to a viewer who can't get into the lab", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, pixelAvatar: null });
    expect((await run()).pixelCharacter).toBeNull();
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, pixelAvatar: { ...LOOK, hairstyle: "gone" } });
    expect((await run()).pixelCharacter).toBeNull();
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, pixelAvatar: LOOK });
    vi.mocked(canEnterPixelLab).mockResolvedValueOnce(false);
    expect((await run()).pixelCharacter).toBeNull();
  });

  it("hides the board link from a viewer who can't get into the lab", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, pixelAvatar: { userId: "u2" } });
    vi.mocked(canEnterPixelLab).mockResolvedValueOnce(false);
    expect((await run()).hasPixelBoard).toBe(false);
  });

  it("hides compliance, education and mentorship from an ordinary peer", async () => {
    const data = await run();
    expect(data).toMatchObject({
      isSelf: false,
      canEdit: false,
      canManageEligibility: false,
      compliance: null,
      education: null,
      mentorship: null,
    });
    expect(getEducationProfile).not.toHaveBeenCalled();
    expect(loadProfileMentorship).not.toHaveBeenCalled();
  });

  it("shows compliance, education and mentorship to Core without an eligibility ceiling lookup for unstaffed members", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const data = await run();
    expect(data.canManageEligibility).toBe(true);
    expect(data.compliance).toMatchObject({ ce: null, agreements: [], staffingForms: [] });
    expect(data.education).not.toBeNull();
    expect(data.mentorship?.mode).toBe("admin");
    expect(prisma.mentorshipPair.groupBy).not.toHaveBeenCalled();
  });

  it("hides warning cases while the warnings flag is off", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    expect((await run()).warningCase).toBeNull();
  });

  it("loads warning cases for Core on someone else's profile only", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    vi.mocked(getUserRoles).mockResolvedValue({ isStaff: false, isCore: true, hasAlumniView: false } as never);
    expect((await run()).warningCase).toEqual({ warnings: [], people: [] });
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date(), user: ACTIVE });
    expect((await run("u1")).warningCase).toBeNull();
  });

  it("loads the member's level-up request for Core and for the member themself", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const req = { submittedAt: "2026-11-12T00:00:00.000Z", answers: [{ label: "Why?", value: "Ready" }], target: null };
    vi.mocked(loadLevelUpRequest).mockResolvedValue(req);
    expect((await run()).levelUpRequest).toEqual(req);
    expect(loadLevelUpRequest).toHaveBeenCalledWith("u2", expect.any(String));
    vi.mocked(loadLevelUpRequest).mockClear();
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date(), user: ACTIVE });
    expect((await run("u1")).levelUpRequest).toEqual(req);
    expect(loadLevelUpRequest).toHaveBeenCalledWith("u1", expect.any(String));
  });

  it("never loads a level-up request for a viewer who is not Core", async () => {
    expect((await run()).levelUpRequest).toBeNull();
    expect(loadLevelUpRequest).not.toHaveBeenCalled();
  });

  it("hides warning cases from a lab mentor who is not Core", async () => {
    vi.mocked(isLabMentor).mockResolvedValue(true);
    expect((await run()).warningCase).toBeNull();
  });

  it("leaves CE outstanding for a staffed member who has a credit but no reflection", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    prisma.projectAssignment.findFirst.mockResolvedValue({ id: "pa1" });
    vi.mocked(myCeStatus).mockResolvedValue({ credits: 1, compliant: false, reflection: null } as never);
    const data = await run();
    expect(myCeStatus).toHaveBeenCalledWith("u2", "t1");
    expect(data.compliance?.ce).toEqual({ termCode: "26F", credits: 1, compliant: false, reflected: false });
  });

  it("marks CE met once the reflection is in", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    prisma.projectAssignment.findFirst.mockResolvedValue({ id: "pa1" });
    vi.mocked(myCeStatus).mockResolvedValue({ credits: 1, compliant: true, reflection: { id: "r1" } } as never);
    const data = await run();
    expect(data.compliance?.ce).toEqual({ termCode: "26F", credits: 1, compliant: true, reflected: true });
  });

  it("gives a lab mentor who is not Core the public mentorship view", async () => {
    vi.mocked(isLabMentor).mockResolvedValue(true);
    const data = await run();
    expect(data.canManageEligibility).toBe(false);
    expect(data.mentorship?.mode).toBe("public");
    expect(data.compliance).toBeNull();
  });

  it("gives the member their own mentorship view, even when they are Core", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date(), user: ACTIVE });
    vi.mocked(isCore).mockResolvedValue(true);
    const data = await run("u1");
    expect(data.mentorship?.mode).toBe("self");
    expect(data.requests).toEqual({ coffeeChat: { state: "open" }, resumeReview: { state: "open" }, history: [] });
    expect(data.compliance).not.toBeNull();
  });

  it("loads the requests between viewer and member, but not on the viewer's own profile", async () => {
    const { loadRequestsBetween } = await import("~/members/lib/coffee-chat.server");
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u2" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date(), user: ACTIVE });
    vi.mocked(loadRequestsBetween).mockClear();
    await run("u2");
    expect(vi.mocked(loadRequestsBetween)).toHaveBeenCalledTimes(1);
    vi.mocked(loadRequestsBetween).mockClear();
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    await run("u1");
    expect(vi.mocked(loadRequestsBetween)).not.toHaveBeenCalled();
  });

  it("hides the tab when the member has no pairings on record", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(hasMentorship).mockReturnValueOnce(false);
    expect((await run()).mentorship).toBeNull();
  });

  it("lets an admin edit someone else's profile and work experience", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);
    const data = await run();
    expect(data.canEdit).toBe(true);
    expect(data.canEditWork).toBe(true);
  });

  it("keeps work experience read-only for an ordinary peer", async () => {
    const data = await run();
    expect(data.canEdit).toBe(false);
    expect(data.canEditWork).toBe(false);
  });
});

describe("loadProfilePage private data", () => {
  const RESUME = {
    resumeKey: "k",
    resumeFileName: "ada.pdf",
    resumeSizeBytes: 10,
    resumeUploadedAt: new Date("2026-02-01T00:00:00Z"),
  };

  it("never sends the resume file key and shows the resume only to the member or an admin", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, ...RESUME });
    const peer = await run();
    expect(peer.resume).toBeNull();
    expect(JSON.stringify(peer)).not.toContain('"resumeKey"');

    vi.mocked(isAdmin).mockResolvedValue(true);
    expect((await run()).resume).toEqual({
      fileName: "ada.pdf",
      uploadedAt: "2026-02-01T00:00:00.000Z",
      sizeBytes: 10,
    });
  });

  it("does not offer the resume to Core alone", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, ...RESUME });
    vi.mocked(isCore).mockResolvedValue(true);
    expect((await run()).resume).toBeNull();
  });

  it("lets Core revoke someone else's pass, and no one their own from here", async () => {
    const peer = await run();
    expect(peer.canRevokeWalletPass).toBe(false);

    vi.mocked(isCore).mockResolvedValue(true);
    expect((await run()).canRevokeWalletPass).toBe(true);

    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date(), user: ACTIVE });
    expect((await run("u1")).canRevokeWalletPass).toBe(false);
  });

  it("does not load notes, the shared inbox, favorites or wallet links", async () => {
    const data = await run();
    expect(data).not.toHaveProperty("notes");
    expect(data).not.toHaveProperty("sharedWithMe");
    expect(data).not.toHaveProperty("favoriteIds");
    expect(data).not.toHaveProperty("wallet");
  });

  it("loads this term's assignments with their level guards for Core only", async () => {
    const row = {
      id: "a1",
      level: "P2",
      domainId: "d1",
      projectId: "p1",
      project: { id: "p1", name: "Analytical Engine", iconEmoji: null },
      domain: { name: "Engineering" },
    };
    prisma.projectAssignment.findMany.mockResolvedValue([row]);
    prisma.user.findUnique.mockResolvedValue({
      ...MEMBER,
      domainEligibilities: [{ id: "e1", level: "P3", domain: { id: "d1", displayName: "Engineering" } }],
    });
    prisma.mentorshipPair.groupBy.mockResolvedValue([{ projectId: "p1", domainId: "d1", _count: { _all: 2 } }]);

    expect((await run()).editableAssignments).toEqual([]);
    expect(prisma.mentorshipPair.groupBy).not.toHaveBeenCalled();
    const peerQueries = prisma.projectAssignment.findMany.mock.calls.length;

    vi.mocked(isCore).mockResolvedValue(true);
    const core = await run();
    expect(prisma.projectAssignment.findMany.mock.calls.length).toBeGreaterThan(peerQueries);
    expect(prisma.projectAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u2", termId: "t1" } }),
    );
    expect(prisma.mentorshipPair.groupBy.mock.calls[0][0].where).toEqual({ mentorUserId: "u2", termId: "t1" });
    expect(core.editableAssignments).toEqual([
      {
        id: "a1",
        level: "P2",
        project: row.project,
        domain: { name: "Engineering" },
        eligibilityLevel: "P3",
        activeMenteeCount: 2,
      },
    ]);
  });

  it("lists active domains only for Core adding a role on someone else's profile", async () => {
    prisma.domain.findMany.mockResolvedValue([{ id: "d1", displayName: "Engineering" }]);
    expect((await run()).allDomains).toEqual([]);
    expect(prisma.domain.findMany).not.toHaveBeenCalled();

    vi.mocked(isCore).mockResolvedValue(true);
    expect((await run()).allDomains).toEqual([{ id: "d1", displayName: "Engineering" }]);
    expect(prisma.domain.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { active: true, isSystem: false } }),
    );

    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date(), user: ACTIVE });
    prisma.domain.findMany.mockClear();
    expect((await run("u1")).allDomains).toEqual([]);
    expect(prisma.domain.findMany).not.toHaveBeenCalled();
  });

  it("shows staff as Staff rather than Core, keeping a real title", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isStaff: true, hasAlumniView: false } as never);
    prisma.coreAssignment.findMany.mockResolvedValue([{ leadTitle: "Core" }, { leadTitle: null }]);
    expect((await run()).roleLabels).toEqual(["Staff"]);

    prisma.coreAssignment.findMany.mockResolvedValue([{ leadTitle: "CTO" }]);
    expect((await run()).roleLabels).toEqual(["Staff", "CTO"]);
    expect(loadActivityHistory).toHaveBeenCalledWith(expect.objectContaining({ isStaff: true }));
  });

  it("labels the hired roles held this term", async () => {
    prisma.coreAssignment.findMany.mockResolvedValue([{ leadTitle: "Director" }, { leadTitle: null }]);
    prisma.domainLeadAssignment.findMany.mockResolvedValue([{ domain: { displayName: "Engineering" } }]);
    prisma.instructorAssignment.findMany.mockResolvedValue([{ offering: { title: "Intro", type: "Class" } }]);
    prisma.technigalaAssignment.findMany.mockResolvedValue([{ id: "t" }]);
    const data = await run();
    expect(data.roleLabels).toEqual([
      "Director",
      "Core",
      "Engineering Lead",
      "Instructor",
      "Technigala Support",
    ]);
  });

  it("counts unsubmitted reviews only for the member themself", async () => {
    prisma.applicationReview.count.mockResolvedValue(3);
    expect((await run()).pendingReviews).toBe(0);
    expect(prisma.applicationReview.count).not.toHaveBeenCalled();

    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date(), user: ACTIVE });
    expect((await run("u1")).pendingReviews).toBe(3);
  });

  it("sends group memberships only to viewers who may see groups", async () => {
    vi.mocked(listActiveGroupsForUser).mockResolvedValue([{ id: "g1", name: "Alumni" }] as never);
    expect((await run()).groups).toEqual([]);
    expect(listActiveGroupsForUser).not.toHaveBeenCalled();

    vi.mocked(canViewForms).mockResolvedValue(true);
    await run();
    expect(listActiveGroupsForUser).toHaveBeenCalledWith("u2", request);
  });

  it("keeps a personal email from viewers who can't edit when a school address is shown instead", async () => {
    const withEmails = { ...MEMBER, daliEmail: "ada@dali.dartmouth.edu", personalEmail: "ada@example.com" };
    prisma.user.findUnique.mockResolvedValue(withEmails);
    expect((await run()).member.personalEmail).toBeNull();

    prisma.user.findUnique.mockResolvedValue({ ...withEmails, daliEmail: null });
    expect((await run()).member.personalEmail).toBe("ada@example.com");

    prisma.user.findUnique.mockResolvedValue(withEmails);
    vi.mocked(isAdmin).mockResolvedValue(true);
    expect((await run()).member.personalEmail).toBe("ada@example.com");
  });

  it("serialises dates and omits the raw department class", async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...MEMBER,
      birthday: new Date("1815-12-10T00:00:00Z"),
      dartmouthDepartmentClass: "GR_TH",
    });
    const data = await run();
    expect(data.member.birthday).toBe("1815-12-10T00:00:00.000Z");
    expect(data.member.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect(data.member.onboardedAt).toBe("2026-01-02T00:00:00.000Z");
    expect(data.member).not.toHaveProperty("dartmouthDepartmentClass");
  });
});
