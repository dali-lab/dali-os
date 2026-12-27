import { describe, it, expect, vi, beforeEach } from "vitest";

const prisma = vi.hoisted(() => ({
  dALIMember: { findUnique: vi.fn() },
  onboardingProfileFormBinding: { findFirst: vi.fn() },
  formSubmission: { count: vi.fn() },
  user: { findUnique: vi.fn() },
  domain: { findMany: vi.fn() },
  projectAssignment: { findMany: vi.fn(), findFirst: vi.fn() },
  mentorshipPair: { groupBy: vi.fn() },
  applicationReview: { count: vi.fn() },
  coreAssignment: { findMany: vi.fn() },
  domainLeadAssignment: { findMany: vi.fn() },
  instructorAssignment: { findMany: vi.fn() },
  technigalaAssignment: { findMany: vi.fn() },
  cECredit: { count: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma }));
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
vi.mock("~/education/lib/ce-credits.server", () => ({ myCeStatus: vi.fn(async () => null), remindMemberCe: vi.fn() }));
vi.mock("~/members/lib/coffee-chat.server", () => ({
  loadRequestsBetween: vi.fn(async () => ({ coffeeChat: { state: "open" }, resumeReview: { state: "open" }, history: [] })),
  sendCoffeeChatInvite: vi.fn(),
}));
vi.mock("~/education/lib/engagement.server", () => ({
  getEducationProfile: vi.fn(async () => ({ attended: [], taught: [], ceCredits: [] })),
}));
vi.mock("~/members/lib/activity-history.server", () => ({ loadActivityHistory: vi.fn(async () => []) }));
vi.mock("~/members/lib/level-up-request.server", () => ({ loadLevelUpRequest: vi.fn(async () => null) }));
vi.mock("~/members/lib/profile-mentorship.server", () => ({
  loadProfileMentorship: vi.fn(async ({ mode }: { mode: string }) => ({ mode, mentors: [], mentees: [], pastMentors: [], pastMentees: [] })),
  hasMentorship: vi.fn(() => true),
}));

import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { canViewForms, isAdmin, isCore, isLabMentor } from "~/lib/roles";
import { listActiveGroupsForUser } from "~/lib/groups.server";
import { getEducationProfile } from "~/education/lib/engagement.server";
import { listMemberStaffingForms } from "~/projects/lib/member-staffing.server";
import { loadActivityHistory } from "../activity-history.server";
import { loadLevelUpRequest } from "../level-up-request.server";
import { hasMentorship, loadProfileMentorship } from "../profile-mentorship.server";
import { myCeStatus } from "~/education/lib/ce-credits.server";
import { canEnterPixelLab } from "~/lib/pixel-lab-access.server";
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
  prisma.user.findUnique.mockResolvedValue(MEMBER);
  prisma.domain.findMany.mockResolvedValue([]);
  prisma.projectAssignment.findMany.mockResolvedValue([]);
  prisma.projectAssignment.findFirst.mockResolvedValue(null);
  prisma.applicationReview.count.mockResolvedValue(0);
  prisma.coreAssignment.findMany.mockResolvedValue([]);
  prisma.domainLeadAssignment.findMany.mockResolvedValue([]);
  prisma.instructorAssignment.findMany.mockResolvedValue([]);
  prisma.technigalaAssignment.findMany.mockResolvedValue([]);
  prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: null, user: ACTIVE });
  prisma.onboardingProfileFormBinding.findFirst.mockResolvedValue({
    form: { id: "f-profile", name: "Welcome", published: true, publicToken: "form-token", _count: { versions: 1 } },
  });
  prisma.formSubmission.count.mockResolvedValue(0);
});

const run = (targetId = "u2") => loadProfilePage({ request, targetId });
function asSelf() {
  prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
  prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date(), user: ACTIVE });
}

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
      mentorship: null,
      levelUpRequest: null,
    });
    expect(getEducationProfile).not.toHaveBeenCalled();
    expect(loadProfileMentorship).not.toHaveBeenCalled();
    expect(loadLevelUpRequest).not.toHaveBeenCalled();
  });

  it("shows compliance, education and mentorship to Core without an eligibility ceiling lookup for unstaffed members", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const data = await run();
    expect(data.canManageEligibility).toBe(true);
    expect(data.compliance).toMatchObject({ ce: null, agreements: [], staffingForms: [] });
    expect(loadActivityHistory).toHaveBeenLastCalledWith(expect.objectContaining({ education: expect.anything() }));
    expect(data.mentorship?.mode).toBe("admin");
    expect(prisma.mentorshipPair.groupBy).not.toHaveBeenCalled();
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

  it("hides the tab when the member has no pairings on record", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(hasMentorship).mockReturnValueOnce(false);
    expect((await run()).mentorship).toBeNull();
  });

  it("loads a level-up request for the member and Core", async () => {
    const req = { submittedAt: "2026-11-12T00:00:00.000Z", domainId: "d1", targetLevel: "P2" as const, answers: [] };
    vi.mocked(loadLevelUpRequest).mockResolvedValue(req);
    vi.mocked(isCore).mockResolvedValue(true);
    expect((await run()).levelUpRequest).toEqual(req);
    expect(loadLevelUpRequest).toHaveBeenLastCalledWith("u2", "t1");
    vi.mocked(isCore).mockResolvedValue(false);
    asSelf();
    expect((await run("u1")).levelUpRequest).toEqual(req);
  });

  it("reads staffing answers only for Core on someone else's profile", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await run();
    expect(listMemberStaffingForms).toHaveBeenLastCalledWith("u2", { withResponses: true });
    asSelf();
    await run("u1");
    expect(listMemberStaffingForms).toHaveBeenLastCalledWith("u1", { withResponses: false });
  });

  it("lets only the member open their signed agreements from the history", async () => {
    await run();
    expect(loadActivityHistory).toHaveBeenLastCalledWith(expect.objectContaining({ linkAgreements: false, agreements: undefined, education: null }));
    asSelf();
    await run("u1");
    expect(loadActivityHistory).toHaveBeenLastCalledWith(expect.objectContaining({ linkAgreements: true, agreements: [] }));
  });

  it("lists domains only for Core on someone else's profile, who can add a role", async () => {
    prisma.domain.findMany.mockResolvedValue([{ id: "d1", displayName: "Engineering" }]);
    expect((await run()).allDomains).toEqual([]);
    vi.mocked(isCore).mockResolvedValue(true);
    expect((await run()).allDomains).toEqual([{ id: "d1", displayName: "Engineering" }]);
    asSelf();
    expect((await run("u1")).allDomains).toEqual([]);
  });

  it("loads group memberships only for viewers who may see groups", async () => {
    expect((await run()).groups).toEqual([]);
    expect(listActiveGroupsForUser).not.toHaveBeenCalled();
    vi.mocked(canViewForms).mockResolvedValueOnce(true);
    await run();
    expect(listActiveGroupsForUser).toHaveBeenCalledWith("u2", request);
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

  it("lets an admin edit someone else's profile", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);
    expect((await run()).canEdit).toBe(true);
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

  it("lets the member or Core revoke the pass, and no one else", async () => {
    const peer = await run();
    expect(peer.canRevokeWalletPass).toBe(false);

    vi.mocked(isCore).mockResolvedValue(true);
    expect((await run()).canRevokeWalletPass).toBe(true);

    prisma.user.findUnique.mockResolvedValue({ ...MEMBER, id: "u1" });
    prisma.dALIMember.findUnique.mockResolvedValue({ onboardedAt: new Date(), user: ACTIVE });
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await run("u1")).canRevokeWalletPass).toBe(true);
  });

  it("does not load notes, the shared inbox, favorites or wallet setup", async () => {
    const data = await run();
    expect(data).not.toHaveProperty("notes");
    expect(data).not.toHaveProperty("sharedWithMe");
    expect(data).not.toHaveProperty("favoriteIds");
    expect(data).not.toHaveProperty("wallet");
  });

  it("shows the eligibility ceiling and mentee counts only to Core, for the current term", async () => {
    const row = {
      id: "a1",
      level: "P2",
      domainId: "d1",
      projectId: "p1",
      project: { id: "p1", name: "Analytical Engine", iconEmoji: null },
      domain: { name: "Engineering" },
      term: { id: "t1", code: "26F", sortKey: 20263 },
    };
    prisma.projectAssignment.findMany.mockResolvedValue([row]);
    prisma.user.findUnique.mockResolvedValue({
      ...MEMBER,
      domainEligibilities: [{ id: "e1", level: "P3", domain: { id: "d1", displayName: "Engineering" } }],
    });
    prisma.mentorshipPair.groupBy.mockResolvedValue([{ projectId: "p1", domainId: "d1", _count: { _all: 2 } }]);

    expect((await run()).editableAssignments).toEqual([]);
    expect(prisma.projectAssignment.findMany).not.toHaveBeenCalled();

    vi.mocked(isCore).mockResolvedValue(true);
    const core = await run();
    expect(prisma.mentorshipPair.groupBy.mock.calls[0][0].where).toEqual({ mentorUserId: "u2", termId: "t1" });
    expect(prisma.projectAssignment.findMany.mock.calls[0][0].where).toEqual({ userId: "u2", termId: "t1" });
    expect(core.editableAssignments[0]).toMatchObject({ id: "a1", eligibilityLevel: "P3", activeMenteeCount: 2 });
  });

  it("labels the hired roles held this term", async () => {
    prisma.coreAssignment.findMany.mockResolvedValue([{ leadTitle: "Director" }, { leadTitle: null }]);
    prisma.domainLeadAssignment.findMany.mockResolvedValue([{ domain: { displayName: "Engineering" } }]);
    prisma.instructorAssignment.findMany.mockResolvedValue([{ offering: { title: "Intro", type: "Class" } }]);
    prisma.technigalaAssignment.findMany.mockResolvedValue([{ id: "t" }]);
    const data = await run();
    expect(data.roleLabels).toEqual([
      "Core · Director",
      "Core",
      "Engineering Lead",
      "Instructor",
      "Technigala Support",
    ]);
  });

  it("counts unsubmitted reviews only for the member themself", async () => {
    prisma.applicationReview.count.mockResolvedValue(3);
    expect((await run()).pendingReviews).toBe(0);
    asSelf();
    expect((await run("u1")).pendingReviews).toBe(3);
  });

  it("keeps a personal email from viewers who can't edit, unless it is the picked or only address", async () => {
    const withEmails = { ...MEMBER, daliEmail: "ada@dali.dartmouth.edu", dartmouthEmail: null, personalEmail: "ada@example.com", preferredEmail: null };
    prisma.user.findUnique.mockResolvedValue(withEmails);
    expect((await run()).member.personalEmail).toBeNull();
    prisma.user.findUnique.mockResolvedValue({ ...withEmails, preferredEmail: "ada@example.com" });
    expect((await run()).member.personalEmail).toBe("ada@example.com");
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
