// Shared loader + action helpers for the unified profile page used by both
// /profile (self) and /members/:id. Keeping these in one place ensures the
// two routes stay byte-for-byte equivalent except for which user id they
// resolve.

import { myCeStatus } from "~/education/lib/ce-credits.server";
import {
  createWorkExperience,
  deleteWorkExperience,
  importWorkExperiences,
  updateWorkExperience,
} from "~/members/lib/work-experience-writes.server";
import {
  updateProfileFields,
  ProfileConflictError,
  ProfileValidationError,
  type ProfileField,
} from "./profile-update.server";
import { redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { splitList } from "~/members/lib/list-input";
import { requireAuth, redirectToPortalUnlessLabMember, isImpersonating } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { resolvePhotoUrl } from "~/lib/photo";
import { graduateProgramLabel } from "~/lib/dartmouth-people";
import { getCollabToken } from "~/lib/collab-token.server";
import { getPresenceUser } from "~/lib/presence-user.server";
import {
  listProfileNotes,
  listSharedWithMe,
  type NoteSummary,
} from "~/members/lib/personal-notes.server";
import { favoritePageIds } from "~/lib/user-pages.server";
import {
  achievementsForMember,
  type Achievement,
} from "~/members/lib/achievements.server";
import { openToPatch, parseJsonList, type OpenToChoices } from "~/members/lib/open-to";
import { groupAssignmentsByTerm, type TermGroup } from "./project-history";
import { listMemberStaffingForms, type MemberStaffingForm } from "~/projects/lib/member-staffing.server";
import { listMySignedDocuments } from "~/signing/lib/state.server";
import {
  canViewForms,
  currentTerm,
  getUserRoles,
  instructorRoleLabel,
  isAdmin,
  isCore,
  isLabMentor,
} from "~/lib/roles";
import { listActiveGroupsForUser } from "~/lib/groups.server";
import { groupKind, orderGroupsForPicker, type GroupKind } from "~/lib/group-kind";
import {
  ALLOWED_LEVELS,
  parseLevel,
  type Level,
} from "~/admin/lib/eligibility";
import {
  applyEligibilityWithNotify,
  removeEligibility,
} from "~/admin/lib/eligibility.server";
import { getOnboardingFormBinding } from "~/members/lib/onboarding-form.server";
import { rotateWalletSecret } from "~/wallet/lib/wallet-token.server";
import { pushWalletPassUpdate } from "~/wallet/lib/wallet-apns.server";
import { walletAppleConfigured } from "~/wallet/lib/wallet-apple.server";
import { walletGoogleConfigured } from "~/wallet/lib/wallet-google.server";
import { loadRequestsBetween, sendCoffeeChatInvite } from "~/members/lib/coffee-chat.server";
import type { RequestsBetween } from "~/members/lib/coffee-chat";
import {
  dateToMonth,
  parseWorkExperience,
  type WorkExperienceItem,
} from "~/members/lib/work-experience";
import { MAX_IMPORTED_JOBS, type SavePayload } from "~/members/lib/work-history-import";
import { getEducationProfile } from "~/education/lib/engagement.server";
import type { AttendanceSummary } from "~/education/lib/session-time";
import {
  mentorshipPairWhere,
  mentorNoteWhere,
} from "~/mentorship/lib/visibility";
import type { OfferingType } from "~/education/lib/offering-type";
import { needsMemberOnboarding } from "~/members/lib/member-onboarding";
import {
  loadRolesView,
  saveOverallRoles,
  setLegacyRole,
  unsetLegacyRole,
  type RolesView,
} from "~/members/lib/legacy-roles.server";
import { BadRequestError } from "~/lib/http-error";
import { reportHistoryCorrection } from "~/members/lib/alumni-history.server";
import { parseJsonList as parseRoleIds } from "~/members/lib/open-to";

export type ProfileMember = {
  id: string;
  firstName: string;
  lastName: string;
  daliEmail: string | null;
  dartmouthEmail: string | null;
  personalEmail: string | null;
  /** The address this member prefers to be reached at ("Primary"). */
  preferredEmail: string | null;
  pronouns: string | null;
  classYear: number | null;
  /** Grad/professional school label ("Thayer" | "Guarini" | "Geisel" | "Tuck")
   *  for enrolled grad students; null for undergrads and employees. */
  gradProgram: string | null;
  majors: string[];
  minors: string[];
  hometown: string | null;
  /** Where they live now ("Based in"); pins them on the Community map. */
  currentLocation: string | null;
  currentLocationCity: string | null;
  currentLocationRegion: string | null;
  currentLocationCountry: string | null;
  currentLocationGeonameId: number | null;
  currentLocationLat: number | null;
  workExperiences: WorkExperienceItem[];
  linkedinUrl: string | null;
  githubUsername: string | null;
  personalSite: string | null;
  timeZone: string | null;
  netId: string | null;
  handle: string | null;
  phoneNumber: string | null;
  birthday: string | null;
  /** Account creation + lab-onboarding timestamps — drive the "New" badge. */
  createdAt: string;
  onboardedAt: string | null;
  dietaryRestrictions: string | null;
  funFact: string | null;
  outsideOfWork: string | null;
  askMeAbout: string[];
  domainEligibilities: Array<{
    id: string;
    level: Level;
    domain: { id: string; displayName: string };
  }>;
};

export type ProfileProjectAssignment = {
  id: string;
  level: string;
  project: { id: string; name: string; iconEmoji: string | null };
  domain: { name: string };
  /** Guards for the Core-only inline level editor, mirroring
   *  /api/projects/assignments/:id/level: the eligibility ceiling a level
   *  can't exceed, and the count of mentees this member still holds on the
   *  assignment (a demotion is blocked while > 0). Null/0 for viewers who
   *  can't edit — the read-only badge doesn't need them. */
  eligibilityLevel: string | null;
  activeMenteeCount: number;
};

export type ProfilePageData = {
  member: ProfileMember;
  roleLabels: string[];
  /** Full-time staff (AdminMembership.isStaff). Shown as a Staff badge. */
  isStaff: boolean;
  /** Graduated former member (stored membershipStatus). Shown as an Alumni
   *  badge — independent of isStaff, so an alum-turned-staff shows both. */
  hasAlumniView: boolean;
  /** The alum's own roles on Legacy projects, only on their own profile. */
  rolesView: RolesView | null;
  termCode: string | null;
  /** Every term the member was staffed, newest first. Level editing applies
   *  only to the current term's group. */
  projectHistory: TermGroup<ProfileProjectAssignment>[];
  pendingReviews: number;
  /** True only when the subject has unsubmitted reviews — gates the activity
   *  row so we don't show "No reviews in progress" to viewers of someone who
   *  isn't on the reviewer roster this cycle. */
  showReviewsRow: boolean;
  isSelf: boolean;
  /** The stored resume; the file key never leaves the server. Null unless the
   *  viewer is the member or an admin. */
  resume: { fileName: string; uploadedAt: string; sizeBytes: number | null } | null;
  /** Requests between the viewer and this member, in both directions. */
  requests: RequestsBetween;
  /** Their "I'm open to" toggles; the first two also gate the request buttons. */
  openTo: OpenToChoices & { portfolioReviews: boolean };
  canEdit: boolean;
  canManageEligibility: boolean;
  /** Personal notes shown in the profile's right-hand rail. On someone else's
   *  profile this is only what they've made public plus anything shared with
   *  the viewer; `sharedWithMe` is populated only on your own profile. */
  notes: NoteSummary[];
  sharedWithMe: NoteSummary[];
  /** Page ids the viewer has starred — drives the per-row favorite toggle. */
  favoriteIds: string[];
  /** Milestone medals shown above the notes rail. Always the full catalog —
   *  the view hides unearned ones on other people's profiles. */
  achievements: Achievement[];
  /** CE standing and signed agreements. Null for viewers who shouldn't see
   *  either — this is compliance and paperwork, not public profile data. */
  compliance: {
    /** Null when the member isn't staffed this term: the credit is a
     *  requirement of being hired, so there's nothing to be compliant with. */
    ce: { termCode: string; credits: number; compliant: boolean; reflected: boolean } | null;
    agreements: {
      signatureId: string;
      bindingId: string;
      documentName: string;
      context: string;
      signedAt: string;
    }[];
    /** This cycle's staffing forms for the member — the surface that used to
     *  live at /projects/my-staffing. Empty outside an open cycle. */
    staffingForms: MemberStaffingForm[];
  } | null;
  allDomains: Array<{ id: string; displayName: string }>;
  photoUrlResolved: string | null;
  collabToken: string | null;
  currentUserId: string;
  presenceUserName: string;
  presencePhotoUrl: string | null;
  presenceSubtitle: string | null;
  /** Re-exported so the view can render the Domains & levels picker without
   *  needing its own admin import. */
  allowedLevels: readonly Level[];
  /** Mentorship pairings + note count for this member. Populated only when
   *  the VIEWER is a lab mentor or Core AND they are not looking at their
   *  own profile — mentees never see anything about notes written about
   *  them. Null in every other case. */
  mentorshipPanel: {
    pairs: Array<{
      id: string;
      role: "mentor" | "mentee";
      counterpart: { id: string; firstName: string; lastName: string; photoUrl: string | null };
      projectName: string;
      domainCode: string;
      termCode: string;
    }>;
    recentNoteCount: number;
  } | null;
  /** Education engagement — attended offerings (note lanes excluded) and
   *  offerings taught. Loaded for self and Core viewers only; null hides the
   *  card entirely for peer viewers. */
  education: {
    attended: Array<{
      offeringId: string;
      title: string;
      type: OfferingType;
      startsAt: Date | null;
      endsAt: Date | null;
      status: string;
      attendance: AttendanceSummary;
      certificateIssuedAt: Date | null;
    }>;
    taught: Array<{
      offeringId: string;
      title: string;
      type: OfferingType;
      termCode: string;
    }>;
    ceCredits: Array<{ termCode: string; count: number }>;

  } | null;
  /** Wallet membership-pass controls — only on your own profile, and only when
   *  the wallet-checkin flag is on for you. Each platform boolean is false when
   *  its signing certs aren't configured on the server (that button hides).
   *  Null hides the Add-to-Wallet section entirely. */
  wallet: { apple: boolean; google: boolean } | null;
  /** Whether the viewer may reset/revoke this member's wallet pass — the member
   *  themself (lost phone) or Core (offboarding / abuse). */
  canRevokeWalletPass: boolean;
  /** Custom and lab-wide groups this member belongs to. Project/domain/term/
   *  offering groups are excluded — those are already shown elsewhere on the
   *  profile as assignments and domain eligibilities. */
  groups: Array<{ id: string; name: string; kind: GroupKind }>;
  /** Whether the viewer may see the Groups card at all — mirrors the Groups
   *  page's own canViewForms gate (Core/Admin/Instructor). */
  canSeeGroups: boolean;
};

const PROFILE_ERRORS: Record<ProfileField, string> = {
  name: "First and last name are required.",
  personalEmail: "Personal email looks malformed.",
  timeZone: "That timezone isn't a recognized IANA zone.",
  classYear: "Class year must be a 4-digit year.",
  birthday: "Birthday must be a valid date.",
  handle: "That handle is already taken — pick another.",
  netId:
    "That NetID is already on another account — contact ops to merge or correct the duplicate.",
  unique:
    "That NetID is already on another account — contact ops to merge or correct the duplicate.",
  askMeAbout: "Pick up to 10 topics, 40 characters each.",
  study: "Add up to 4 majors or minors, 60 characters each.",
  textLength: "Keep it under 300 characters.",
};

const TEXT_FIELDS = [
  "firstName",
  "lastName",
  "pronouns",
  "hometown",
  "currentLocation",
  "linkedinUrl",
  "githubUsername",
  "personalSite",
  "timeZone",
  "dietaryRestrictions",
  "phoneNumber",
  "netId",
  "handle",
  "personalEmail",
  "preferredEmail",
] as const;

async function loadProjectAssignments(
  targetId: string,
  canManageEligibility: boolean,
  term: { id: string } | null,
) {
  const projectAssignmentRows = await prisma.projectAssignment.findMany({
    where: { userId: targetId },
    select: {
      id: true,
      level: true,
      domainId: true,
      projectId: true,
      project: { select: { id: true, name: true, iconEmoji: true } },
      domain: { select: { name: true } },
      term: { select: { id: true, code: true, sortKey: true } },
    },
    orderBy: { project: { name: "asc" } },
  });
  // Inline level editing is Core-only; the demotion guard needs the mentee
  // counts, so they are only fetched when the editor will render.
  const menteeCountByProjectDomain = new Map<string, number>();
  if (
    canManageEligibility &&
    term &&
    projectAssignmentRows.some((a) => a.term.id === term.id)
  ) {
    const grouped = await prisma.mentorshipPair.groupBy({
      by: ["projectId", "domainId"],
      where: { mentorUserId: targetId, termId: term.id },
      _count: { _all: true },
    });
    for (const g of grouped) {
      menteeCountByProjectDomain.set(`${g.projectId}:${g.domainId}`, g._count._all);
    }
  }
  return { projectAssignmentRows, menteeCountByProjectDomain };
}

// Admin is an access grant and "Lab Member" is what everyone on the page is,
// so neither counts as a hired role.
const EMPTY_REQUESTS: RequestsBetween = {
  coffeeChat: { state: "open" },
  resumeReview: { state: "open" },
  history: [],
};

async function loadHiredRoles(targetId: string, term: { id: string } | null) {
  if (!term) return [[], [], [], []] as const;
  return Promise.all([
    prisma.coreAssignment.findMany({
      where: { userId: targetId, termId: term.id },
      select: { leadTitle: true },
    }),
    prisma.domainLeadAssignment.findMany({
      where: { userId: targetId, termId: term.id },
      select: { domain: { select: { displayName: true } } },
    }),
    prisma.instructorAssignment.findMany({
      where: { userId: targetId, termId: term.id },
      select: { offering: { select: { title: true, type: true } } },
    }),
    prisma.technigalaAssignment.findMany({
      where: { userId: targetId, termId: term.id },
      select: { id: true },
    }),
  ]);
}

async function loadCompliance(
  targetId: string,
  term: { id: string; code: string } | null,
  isStaff: boolean,
): Promise<NonNullable<ProfilePageData["compliance"]>> {
  const [staffedThisTerm, signed, staffingForms] = await Promise.all([
    term
      ? prisma.projectAssignment.findFirst({
          where: { userId: targetId, termId: term.id },
          select: { id: true },
        })
      : Promise.resolve(null),
    listMySignedDocuments(targetId),
    listMemberStaffingForms(targetId),
  ]);
  // Full-time staff are exempt from the student checklist, so they get no CE
  // line even when staffed.
  const ce =
    term && staffedThisTerm && !isStaff
      ? await myCeStatus(targetId, term.id).then((row) =>
          row
            ? { termCode: term.code, credits: row.credits, compliant: row.compliant, reflected: row.reflection !== null }
            : null,
        )
      : null;
  return {
    ce,
    staffingForms,
    agreements: signed.map((d) => ({
      signatureId: d.signatureId,
      bindingId: d.bindingId,
      documentName: d.documentName,
      context: d.context,
      signedAt: d.signedAt.toISOString(),
    })),
  };
}

// Any lab mentor sees every pair and note here; the scope helpers only narrow
// a non-mentor caller.
async function loadMentorshipPanel(
  viewerId: string,
  targetId: string,
): Promise<NonNullable<ProfilePageData["mentorshipPanel"]>> {
  const [pairScope, noteScope] = await Promise.all([
    mentorshipPairWhere(viewerId),
    mentorNoteWhere(viewerId),
  ]);
  const [asMentor, asMentee, noteCount] = await Promise.all([
    prisma.mentorshipPair.findMany({
      where: { AND: [pairScope, { mentorUserId: targetId }] },
      select: {
        id: true,
        mentee: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
        project: { select: { name: true } },
        domain: { select: { code: true } },
        term: { select: { code: true } },
      },
    }),
    prisma.mentorshipPair.findMany({
      where: { AND: [pairScope, { menteeUserId: targetId }] },
      select: {
        id: true,
        mentor: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
        project: { select: { name: true } },
        domain: { select: { code: true } },
        term: { select: { code: true } },
      },
    }),
    prisma.mentorNote.count({
      where: {
        AND: [noteScope, { OR: [{ mentorId: targetId }, { menteeId: targetId }] }],
      },
    }),
  ]);
  const rawPairs = [
    ...asMentor.map((p) => ({
      id: p.id,
      role: "mentor" as const,
      counterpart: p.mentee,
      projectName: p.project.name,
      domainCode: p.domain.code,
      termCode: p.term.code,
    })),
    ...asMentee.map((p) => ({
      id: p.id,
      role: "mentee" as const,
      counterpart: p.mentor,
      projectName: p.project.name,
      domainCode: p.domain.code,
      termCode: p.term.code,
    })),
  ];
  // A member can appear in more than one pair; resolve each avatar once.
  const counterpartPhotos = new Map(
    await Promise.all(
      [...new Map(rawPairs.map((p) => [p.counterpart.id, p.counterpart.photoUrl]))].map(
        async ([id, raw]) => [id, await resolvePhotoUrl(raw)] as const,
      ),
    ),
  );
  return {
    pairs: rawPairs.map((p) => ({
      ...p,
      counterpart: {
        id: p.counterpart.id,
        firstName: p.counterpart.firstName,
        lastName: p.counterpart.lastName,
        photoUrl: counterpartPhotos.get(p.counterpart.id) ?? null,
      },
    })),
    recentNoteCount: noteCount,
  };
}

async function redirectIfPendingOnboarding(userId: string): Promise<void> {
  const membership = await prisma.dALIMember.findUnique({
    where: { userId },
    select: {
      onboardedAt: true,
      user: { select: { membershipStatus: true, adminMembership: { select: { isStaff: true } } } },
    },
  });
  if (!membership) return;
  const pending = needsMemberOnboarding({
    onboardedAt: membership.onboardedAt,
    membershipStatus: membership.user.membershipStatus,
    isStaff: membership.user.adminMembership?.isStaff === true,
  });
  if (!pending) return;
  const profileForm = await getOnboardingFormBinding();
  if (!profileForm?.published || !profileForm.publicToken) return;
  const submitted = await prisma.formSubmission.count({
    where: { userId, formId: profileForm.formId },
  });
  if (submitted === 0) throw redirect(`/forms/fill/${profileForm.publicToken}`);
}

export async function loadProfilePage({
  request,
  targetId,
}: {
  request: Request;
  targetId: string;
}): Promise<ProfilePageData> {
  const auth = await requireAuth(request);
  if (!auth.ok) throw redirectToLogin(request);
  const portalRedirect = await redirectToPortalUnlessLabMember(auth, request);
  if (portalRedirect) throw portalRedirect;

  const isSelf = auth.user.sub === targetId;

  const viewerId = auth.user.sub;

  const [member, canManageEligibility, adminViewer, viewerIsLabMentor, term, roles, collabToken] =
    await Promise.all([
    prisma.user.findUnique({
    where: { id: targetId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      daliEmail: true,
      dartmouthEmail: true,
      personalEmail: true,
      preferredEmail: true,
      pronouns: true,
      classYear: true,
      dartmouthDepartmentClass: true,
      majors: true,
      minors: true,
      hometown: true,
      currentLocation: true,
      currentLocationCity: true,
      currentLocationRegion: true,
      currentLocationCountry: true,
      currentLocationGeonameId: true,
      currentLocationLat: true,
      openToCoffeeChats: true,
      openToResumeReviews: true,
      openToPortfolioReviews: true,
      openToMentoring: true,
      openToSpeaking: true,
      funFact: true,
      outsideOfWork: true,
      askMeAbout: true,
      workExperiences: {
        // Current jobs first, then most recent.
        orderBy: [{ endDate: { sort: "desc", nulls: "first" } }, { startDate: "desc" }],
        select: {
          id: true,
          company: true,
          position: true,
          description: true,
          location: true,
          workMode: true,
          startDate: true,
          endDate: true,
        },
      },
      linkedinUrl: true,
      resumeKey: true,
      resumeFileName: true,
      resumeSizeBytes: true,
      resumeUploadedAt: true,
      githubUsername: true,
      personalSite: true,
      timeZone: true,
      photoUrl: true,
      netId: true,
      handle: true,
      phoneNumber: true,
      birthday: true,
      createdAt: true,
      daliMember: { select: { onboardedAt: true } },
      dietaryRestrictions: true,
      domainEligibilities: {
        select: {
          id: true,
          level: true,
          domain: { select: { id: true, displayName: true } },
        },
        orderBy: { domain: { displayName: "asc" } },
      },
    },
  }),
      isCore(viewerId, request),
      isAdmin(viewerId),
      isSelf ? false : isLabMentor(viewerId, undefined, request),
      currentTerm(request),
      getUserRoles(targetId, request),
      getCollabToken(request),
      isSelf ? redirectIfPendingOnboarding(targetId) : undefined,
    ]);
  if (!member) throw new Response("Not found", { status: 404 });

  const canEdit = adminViewer || isSelf;
  const canSeeCompliance = isSelf || canManageEligibility;
  const viewerCanSeeMentorshipPanel = !isSelf && (canManageEligibility || viewerIsLabMentor);
  // Education engagement is for the member themself and Core, not peer browsing.
  const canSeeEducation = isSelf || canManageEligibility;
  const hideNotes = isImpersonating(auth);

  const [
    allDomains,
    photoUrlResolved,
    presenceUser,
    canSeeGroups,
    memberGroups,
    { projectAssignmentRows, menteeCountByProjectDomain },
    pendingReviews,
    [coreTitles, domainLeadRows, instructorRows, technigalaRows],
    notes,
    sharedWithMe,
    achievements,
    favoriteIds,
    compliance,
    education,
    requests,
    mentorshipPanel,
  ] = await Promise.all([
    prisma.domain.findMany({
      where: { active: true },
      select: { id: true, displayName: true },
      orderBy: { displayName: "asc" },
    }),
    resolvePhotoUrl(member.photoUrl),
    getPresenceUser(viewerId),
    canViewForms(viewerId, request),
    listActiveGroupsForUser(targetId, request),
    loadProjectAssignments(targetId, canManageEligibility, term),
    prisma.applicationReview.count({
      where: { cycleReviewer: { userId: targetId }, submittedAt: null },
    }),
    loadHiredRoles(targetId, term),
    // An impersonating admin gets neither private notes on the profile they
    // are wearing nor that member's "shared with me" inbox.
    hideNotes ? Promise.resolve([]) : listProfileNotes(targetId, viewerId),
    isSelf && !hideNotes ? listSharedWithMe(viewerId) : Promise.resolve([]),
    achievementsForMember(targetId),
    favoritePageIds(viewerId),
    canSeeCompliance ? loadCompliance(targetId, term, roles.isStaff) : null,
    canSeeEducation ? getEducationProfile(targetId) : null,
    isSelf ? EMPTY_REQUESTS : loadRequestsBetween(viewerId, targetId),
    viewerCanSeeMentorshipPanel ? loadMentorshipPanel(viewerId, targetId) : null,
  ]);

  const profileGroups = memberGroups.filter((g) => {
    const kind = groupKind(g);
    return kind === "custom" || kind === "lab";
  });
  const groups = orderGroupsForPicker(profileGroups, profileGroups.map((g) => g.id)).map((g) => ({
    id: g.id,
    name: g.name,
    kind: groupKind(g),
  }));

  const wallet = isSelf
    ? { apple: walletAppleConfigured(), google: walletGoogleConfigured() }
    : null;
  const canRevokeWalletPass = isSelf || canManageEligibility;

  const eligibilityByDomain = new Map(
    member.domainEligibilities.map((e) => [e.domain.id, e.level as string]),
  );
  const projectHistory = groupAssignmentsByTerm(
    projectAssignmentRows,
    term?.id ?? null,
  ).map((g) => ({
    ...g,
    assignments: g.assignments.map(
      (a): ProfileProjectAssignment => ({
        id: a.id,
        level: a.level,
        project: a.project,
        domain: { name: a.domain.name },
        eligibilityLevel:
          canManageEligibility && g.isCurrent
            ? eligibilityByDomain.get(a.domainId) ?? null
            : null,
        activeMenteeCount: g.isCurrent
          ? menteeCountByProjectDomain.get(`${a.projectId}:${a.domainId}`) ?? 0
          : 0,
      }),
    ),
  }));

  const roleLabels = [
    ...coreTitles.map((c) => (c.leadTitle ? `Core — ${c.leadTitle}` : "Core")),
    ...domainLeadRows.map((d) => `${d.domain.displayName} Lead`),
    // Named by what they teach: "Instructor" alone doesn't identify a post, and
    // a member can hold several in one term.
    ...instructorRows.map((i) => instructorRoleLabel(i.offering.type, i.offering.title)),
    ...(technigalaRows.length > 0 ? ["Technigala Support"] : []),
  ];

  // Convert the raw People-API code to a label server-side; only the label
  // (gradProgram) crosses the wire, not the underlying department_class.
  const {
    dartmouthDepartmentClass,
    createdAt: memberCreatedAt,
    daliMember: memberDaliMember,
    resumeKey,
    resumeFileName,
    resumeSizeBytes,
    resumeUploadedAt,
    openToCoffeeChats,
    openToResumeReviews,
    openToPortfolioReviews,
    openToMentoring,
    openToSpeaking,
    ...memberFields
  } = member;

  return {
    member: {
      ...memberFields,
      gradProgram: graduateProgramLabel(dartmouthDepartmentClass),
      workExperiences: member.workExperiences.map(({ startDate, endDate, ...w }) => ({
        ...w,
        startMonth: startDate ? dateToMonth(startDate) : "",
        endMonth: endDate ? dateToMonth(endDate) : null,
      })),
      birthday: member.birthday ? member.birthday.toISOString() : null,
      createdAt: memberCreatedAt.toISOString(),
      onboardedAt: memberDaliMember?.onboardedAt
        ? memberDaliMember.onboardedAt.toISOString()
        : null,
      domainEligibilities: member.domainEligibilities.map((e) => ({
        id: e.id,
        level: e.level as Level,
        domain: e.domain,
      })),
    },
    roleLabels,
    isStaff: roles.isStaff,
    hasAlumniView: roles.hasAlumniView,
    rolesView: isSelf && roles.hasAlumniView ? await loadRolesView(targetId) : null,
    termCode: term?.code ?? null,
    projectHistory,
    pendingReviews,
    showReviewsRow: pendingReviews > 0,
    isSelf,
    resume:
      resumeKey && resumeFileName && resumeUploadedAt && (isSelf || adminViewer)
        ? { fileName: resumeFileName, uploadedAt: resumeUploadedAt.toISOString(), sizeBytes: resumeSizeBytes }
        : null,
    requests,
    openTo: {
      coffeeChats: openToCoffeeChats,
      resumeReviews: openToResumeReviews,
      portfolioReviews: openToPortfolioReviews,
      mentoring: openToMentoring,
      speaking: openToSpeaking,
    },
    canEdit,
    canManageEligibility,
    notes,
    sharedWithMe,
    favoriteIds: [...favoriteIds],
    achievements,
    compliance,
    allDomains,
    photoUrlResolved,
    collabToken,
    currentUserId: auth.user.sub,
    presenceUserName: presenceUser?.name ?? auth.user.email,
    presencePhotoUrl: presenceUser?.photoUrl ?? null,
    presenceSubtitle: presenceUser?.subtitle ?? null,
    allowedLevels: ALLOWED_LEVELS,
    education,
    wallet,
    canRevokeWalletPass,
    groups,
    canSeeGroups,

    mentorshipPanel,
  };
}

export type ProfileActionResult =
  | { error: string }
  | { imported: number }
  | { ok: true }
  | null;

export async function importExperiences(
  form: FormData,
  viewerId: string,
  targetId: string,
): Promise<ProfileActionResult> {
  if (viewerId !== targetId) {
    return { error: "You can only import your own work history." };
  }

  let jobs: unknown;
  try {
    jobs = JSON.parse(String(form.get("jobs") ?? ""));
  } catch {
    return { error: "Couldn't read the jobs to add." };
  }
  if (!Array.isArray(jobs) || jobs.length === 0) return { error: "Pick at least one job to add." };
  if (jobs.length > MAX_IMPORTED_JOBS) return { error: `Add up to ${MAX_IMPORTED_JOBS} jobs at a time.` };

  const rows = [];
  for (const [i, job] of (jobs as Partial<SavePayload>[]).entries()) {
    const get = (field: string) => String((job as Record<string, unknown> | null)?.[field] ?? "");
    const parsed = parseWorkExperience(get);
    if (!parsed.ok) {
      return { error: `Row ${i + 1} (${get("position").trim()} at ${get("company").trim()}): ${parsed.error}` };
    }
    rows.push({ ...parsed.value, userId: targetId });
  }
  await importWorkExperiences({ userId: targetId, rows });
  return { imported: rows.length };
}

export async function runProfileAction({
  request,
  targetId,
}: {
  request: Request;
  targetId: string;
}): Promise<ProfileActionResult | Response> {
  const auth = await requireAuth(request);
  if (!auth.ok) throw redirectToLogin(request);
  const portalRedirect = await redirectToPortalUnlessLabMember(auth, request);
  if (portalRedirect) throw portalRedirect;

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "profile");

  if (intent === "revoke-wallet-pass") {
    // Self-service reset (lost/stolen phone) or Core revoking for a member
    // (offboarding / abuse). Rotating the secret invalidates every barcode that
    // member has downloaded; they re-add the pass to get a working one.
    if (auth.user.sub !== targetId && !(await isCore(auth.user.sub))) {
      return { error: "You don't have permission to reset this member's pass." };
    }
    await rotateWalletSecret(targetId, { actorId: auth.user.sub, request });
    // Rotating changes the barcode; nudge registered devices to re-fetch the
    // pass carrying the new barcode so the dead-barcode window is minimised.
    // Self-guards (no-op when unconfigured) and never throws.
    await pushWalletPassUpdate(targetId);
    return redirect(redirectPathFor(request, targetId));
  }

  if (intent === "save-roles" || intent === "set-role" || intent === "report-history") {
    if (auth.user.sub !== targetId || !(await getUserRoles(targetId, request)).hasAlumniView) {
      return { error: "Only alumni can change their own roles." };
    }
    try {
      if (intent === "save-roles") {
        await saveOverallRoles(targetId, parseRoleIds(String(form.get("domainIds") ?? "")));
      } else if (intent === "set-role") {
        const domainId = String(form.get("domainId") ?? "");
        const projectId = String(form.get("projectId") ?? "");
        if (domainId === "") await unsetLegacyRole(targetId, projectId);
        else await setLegacyRole(targetId, projectId, domainId);
      } else {
        const note = String(form.get("note") ?? "");
        if (note.trim() === "") return { error: "The note is empty." };
        await reportHistoryCorrection(targetId, note);
      }
    } catch (e) {
      if (e instanceof BadRequestError) return { error: e.message };
      throw e;
    }
    return { ok: true };
  }

  if (intent === "coffee-chat") {
    return sendCoffeeChatInvite(auth.user.sub, targetId);
  }
  if (intent === "resume-review") {
    return sendCoffeeChatInvite(auth.user.sub, targetId, "ResumeReview");
  }

  if (intent === "add-eligibility" || intent === "set-eligibility-level") {
    if (!(await isCore(auth.user.sub))) {
      return { error: "You don't have permission to assign domains." };
    }
    const domainId = String(form.get("domainId") ?? "");
    const level = parseLevel(form.get("level"));
    if (!domainId || !level) {
      return { error: "Pick a domain and a level." };
    }
    await applyEligibilityWithNotify({
      userId: targetId,
      domainId,
      level,
      actorId: auth.user.sub,
      request,
    });
    return null;
  }

  if (intent === "remove-eligibility") {
    if (!(await isCore(auth.user.sub))) {
      return { error: "You don't have permission to remove domains." };
    }
    const eligibilityId = String(form.get("eligibilityId") ?? "");
    if (!eligibilityId) return { error: "Missing eligibility id." };
    await removeEligibility({ id: eligibilityId, actorId: auth.user.sub, request });
    return null;
  }

  if (intent === "update-photo") {
    if (!(await isAdmin(auth.user.sub)) && auth.user.sub !== targetId) {
      return { error: "You don't have permission to edit this member." };
    }
    const photoUrlRaw = (form.get("photoUrl") as string | null)?.trim() ?? "";
    await updateProfileFields(
      targetId,
      { photoUrl: photoUrlRaw },
      { allowNetId: false, actorId: auth.user.sub, request },
    );
    return redirect(redirectPathFor(request, targetId));
  }

  if (intent === "import-experiences") {
    return importExperiences(form, auth.user.sub, targetId);
  }

  // Default: profile field update. Editable by admins or the member themself.
  const admin = await isAdmin(auth.user.sub);
  if (!admin && auth.user.sub !== targetId) {
    return { error: "You don't have permission to edit this member." };
  }

  if (intent === "save-experience") {
    const parsed = parseWorkExperience((f) => String(form.get(f) ?? ""));
    if (!parsed.ok) return { error: parsed.error };
    const experienceId = String(form.get("experienceId") ?? "");
    if (experienceId) {
      // Scoped to the profile's owner so an id from another profile is a no-op.
      await updateWorkExperience({
        userId: targetId,
        actorId: auth.user.sub,
        where: { id: experienceId },
        data: parsed.value,
      });
    } else {
      await createWorkExperience({ userId: targetId, actorId: auth.user.sub, data: parsed.value });
    }
    return null;
  }

  if (intent === "update-alumni-details") {
    try {
      await updateProfileFields(
        targetId,
        {
          funFact: String(form.get("funFact") ?? ""),
          outsideOfWork: String(form.get("outsideOfWork") ?? ""),
          askMeAbout: parseJsonList(String(form.get("askMeAbout") ?? "")),
        },
        { allowNetId: false, actorId: auth.user.sub, request },
      );
      const on = (key: string) => form.get(key) === "on";
      await updateProfileFields(
        targetId,
        {
          openTo: openToPatch({
            coffeeChats: on("coffeeChats"),
            resumeReviews: on("resumeReviews"),
            mentoring: on("mentoring"),
            speaking: on("speaking"),
          }),
        },
        { allowNetId: false, actorId: auth.user.sub, request },
      );
    } catch (e) {
      if (e instanceof ProfileValidationError || e instanceof ProfileConflictError) {
        return { error: PROFILE_ERRORS[e.field] };
      }
      throw e;
    }
    return null;
  }

  if (intent === "delete-experience") {
    await deleteWorkExperience({
      userId: targetId,
      actorId: auth.user.sub,
      experienceId: String(form.get("experienceId") ?? ""),
    });
    return null;
  }

  const text = (field: string) => (form.get(field) as string | null) ?? "";
  try {
    await updateProfileFields(
      targetId,
      {
        ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, text(f)])),
        majors: splitList(text("majors")),
        minors: splitList(text("minors")),
        classYear: text("classYear"),
        birthday: text("birthday"),
        currentLocationGeonameId: text("currentLocationGeonameId"),
      },
      { allowNetId: true, actorId: auth.user.sub, request },
    );
  } catch (e) {
    if (e instanceof ProfileValidationError || e instanceof ProfileConflictError) {
      return { error: PROFILE_ERRORS[e.field] };
    }
    throw e;
  }

  return redirect(redirectPathFor(request, targetId));
}

// /profile saves stay on /profile; /members/:id saves stay there. Falling
// back to the member page if the referer is missing keeps the response from
// landing somewhere random.
function redirectPathFor(request: Request, targetId: string): string {
  try {
    const url = new URL(request.url);
    if (url.pathname === "/profile") return "/profile";
  } catch {}
  return `/members/${targetId}`;
}
