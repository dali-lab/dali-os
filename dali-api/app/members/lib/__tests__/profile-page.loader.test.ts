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
vi.mock("~/lib/core-members.server", () => ({ listActiveCoreMembers: vi.fn(async () => []) }));vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  redirectNonMemberToPortal: vi.fn(),
  isImpersonating: vi.fn(() => false),
}));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302 })) }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (u: string | null) => u) }));
vi.mock("~/lib/dartmouth-people", () => ({ graduateProgramLabel: vi.fn(() => null) }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn(async () => "tok") }));
vi.mock("~/lib/presence-user.server", () => ({ getPresenceUser: vi.fn(async () => null) }));
vi.mock("~/members/lib/personal-notes.server", () => ({
  listProfileNotes: vi.fn(async () => []),
  listSharedWithMe: vi.fn(async () => []),
}));
vi.mock("~/lib/user-pages.server", () => ({ favoritePageIds: vi.fn(async () => new Set()) }));
vi.mock("~/members/lib/achievements.server", () => ({ achievementsForMember: vi.fn(async () => []) }));
vi.mock("~/projects/lib/member-staffing.server", () => ({ listMemberStaffingForms: vi.fn(async () => []) }));
vi.mock("~/signing/lib/state.server", () => ({ listMySignedDocuments: vi.fn(async () => []) }));
vi.mock("~/lib/roles", () => ({
  canViewForms: vi.fn(async () => false),
  coreRoleLabel: (title: string | null) => title || "Core",
  currentTerm: vi.fn(async () => ({ id: "t1", code: "26F" })),
  getUserRoles: vi.fn(async () => ({ isStaff: false, isAlumni: false })),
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
vi.mock("~/wallet/lib/wallet-apple.server", () => ({ walletAppleConfigured: vi.fn(() => false) }));
vi.mock("~/wallet/lib/wallet-google.server", () => ({ walletGoogleConfigured: vi.fn(() => false) }));
vi.mock("~/lib/timezone", () => ({ isValidTimezone: vi.fn() }));
vi.mock("~/lib/geocode.server", () => ({ geocodePlace: vi.fn() }));
vi.mock("~/members/lib/coffee-chat.server", () => ({
  hasOutgoingCoffeeChat: vi.fn(async () => false),
  sendCoffeeChatInvite: vi.fn(),
}));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/members/lib/activity-history.server", () => ({ loadActivityHistory: vi.fn(async () => []) }));
vi.mock("~/members/lib/level-up-request.server", () => ({ loadLevelUpRequest: vi.fn(async () => null) }));
vi.mock("~/members/lib/profile-mentorship.server", () => ({
  loadProfileMentorship: vi.fn(async ({ mode }: { mode: string }) => ({ mode, mentor: null, mentees: [], pastMentors: [], pastMentees: [] })),
  hasMentorship: vi.fn(() => true),
}));
vi.mock("~/education/lib/engagement.server", () => ({
  getEducationProfile: vi.fn(async () => ({ attended: [], taught: [], ceCredits: [] })),
}));

import { requireAuth, redirectNonMemberToPortal, isImpersonating } from "~/lib/auth";
import { listProfileNotes, listSharedWithMe } from "~/members/lib/personal-notes.server";
import { walletAppleConfigured } from "~/wallet/lib/wallet-apple.server";
import { canViewForms, getUserRoles, isAdmin, isCore, isLabMentor } from "~/lib/roles";
import { listActiveGroupsForUser } from "~/lib/groups.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getEducationProfile } from "~/education/lib/engagement.server";
import { loadLevelUpRequest } from "~/members/lib/level-up-request.server";
import { hasMentorship, loadProfileMentorship } from "~/members/lib/profile-mentorship.server";
import { loadProfilePage } from "../profile-page.server";

const request = new Request("http://localhost/members/u2");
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
  vi.mocked(redirectNonMemberToPortal).mockResolvedValue(null as never);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isAdmin).mockResolvedValue(false);
  vi.mocked(isLabMentor).mockResolvedValue(false);
  vi.mocked(canViewForms).mockResolvedValue(false);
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
  prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: null });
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
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true } as never);
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    expect((await run()).warningCase).toBeNull();
  });

  it("loads warning cases for Core on someone else's profile only", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true } as never);
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    expect((await run()).warningCase).toEqual({ warnings: [], people: [] });
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date() });
    expect((await run("u1")).warningCase).toBeNull();
  });

  it("loads the member's level-up request for Core and for the member themself", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const req = { submittedAt: "2026-11-12T00:00:00.000Z", answers: [{ label: "Why?", value: "Ready" }] };
    vi.mocked(loadLevelUpRequest).mockResolvedValue(req);
    expect((await run()).levelUpRequest).toEqual(req);
    expect(loadLevelUpRequest).toHaveBeenCalledWith("u2", expect.any(String));
    vi.mocked(loadLevelUpRequest).mockClear();
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date() });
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

  it("gives a lab mentor who is not Core the public mentorship view", async () => {
    vi.mocked(isLabMentor).mockResolvedValue(true);
    const data = await run();
    expect(data.canManageEligibility).toBe(false);
    expect(data.mentorship?.mode).toBe("public");
    expect(data.compliance).toBeNull();
  });

  it("gives the member their own mentorship view, even when they are Core", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date() });
    vi.mocked(isCore).mockResolvedValue(true);
    const data = await run("u1");
    expect(data.mentorship?.mode).toBe("self");
    expect(data.coffeeChatSent).toBe(false);
    expect(data.compliance).not.toBeNull();
  });

  it("hides the tab when the member has no pairings on record", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(hasMentorship).mockReturnValueOnce(false);
    expect((await run()).mentorship).toBeNull();
  });

  it("lets an admin edit someone else's work experience but not their profile", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);
    const data = await run();
    expect(data.canEdit).toBe(false);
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

  it("asks for the profile's notes as the viewer and skips the inbox on someone else's profile", async () => {
    await run();
    expect(listProfileNotes).toHaveBeenCalledWith("u2", "u1");
    expect(listSharedWithMe).not.toHaveBeenCalled();
  });

  it("shows the viewer's 'shared with me' inbox only on their own profile", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date() });
    await run("u1");
    expect(listSharedWithMe).toHaveBeenCalledWith("u1");
  });

  it("hides every note and the inbox while an admin is impersonating", async () => {
    vi.mocked(isImpersonating).mockReturnValue(true);
    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date() });
    vi.mocked(listProfileNotes).mockResolvedValue([{ id: "private" }] as never);
    const data = await run("u1");
    expect(data.notes).toEqual([]);
    expect(data.sharedWithMe).toEqual([]);
    expect(listProfileNotes).not.toHaveBeenCalled();
    expect(listSharedWithMe).not.toHaveBeenCalled();
    vi.mocked(isImpersonating).mockReturnValue(false);
  });

  it("gives wallet details only to the member, and pass revocation to the member or Core", async () => {
    vi.mocked(walletAppleConfigured).mockReturnValue(true);
    const peer = await run();
    expect(peer.wallet).toBeNull();
    expect(peer.canRevokeWalletPass).toBe(false);

    vi.mocked(isCore).mockResolvedValue(true);
    const core = await run();
    expect(core.wallet).toBeNull();
    expect(core.canRevokeWalletPass).toBe(true);

    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date() });
    vi.mocked(isCore).mockResolvedValue(false);
    const self = await run("u1");
    expect(self.wallet).toEqual({ apple: true, google: false });
    expect(self.canRevokeWalletPass).toBe(true);
    vi.mocked(walletAppleConfigured).mockReturnValue(false);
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

    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date() });
    prisma.domain.findMany.mockClear();
    expect((await run("u1")).allDomains).toEqual([]);
    expect(prisma.domain.findMany).not.toHaveBeenCalled();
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
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date() });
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
