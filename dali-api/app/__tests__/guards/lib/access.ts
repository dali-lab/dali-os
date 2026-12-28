import { type HandlerKind, type Reach, handlerReach } from "./handlers";

/**
 * The access tiers a handler can reach, weakest first. A handler's tiers are every tier whose
 * helper it calls; `strongest()` picks the one that decides who gets in.
 */
export const TIERS = [
  "none",
  "static",
  "authenticated",
  "portal",
  "scoped",
  "labMember",
  "currentMember",
  "core",
  "admin",
  "signature",
  "apiKey",
  "secret",
] as const;
export type Tier = (typeof TIERS)[number];

/** Helpers that only prove who is signed in. Any account passes them, including a self-made portal account. */
export const AUTHENTICATION_HELPERS = [
  "getBetterAuthUser",
  "getPresenceUser",
  "requireAuth",
  "resolveBetterAuthAuth",
] as const;

/**
 * Helpers that decide what the signed-in account may reach. A handler that calls `requireAuth`
 * must also call one of these, or be listed in the signed-in baseline.
 *
 * Add a helper here only when it returns or enforces an access decision about the caller.
 * A helper that tailors a response, or that turns one kind of account away while letting every
 * other account through (`redirectPartnerToPortal`), does not belong.
 */
export const AUTHORIZATION_HELPERS: Record<string, Tier> = {
  isAdmin: "admin",
  isAdminViaEnv: "admin",

  canGrantRoles: "admin",

  canManageStaffing: "core",
  canViewPartnerThread: "core",
  canViewStaffing: "core",
  isCore: "core",
  requireCore: "core",

  guardFeatureOutsideAlumniView: "currentMember",
  isCurrentMember: "currentMember",

  hasLabMemberRecord: "labMember",
  isLabMember: "labMember",
  isLabMemberSession: "labMember",
  canEnterPixelLab: "labMember",
  redirectToPortalUnlessLabMember: "labMember",
  requireLabMemberSession: "labMember",

  authorizeCollabDoc: "scoped",
  canBuildForm: "scoped",
  canCreateForm: "scoped",
  canEditFile: "scoped",
  canEditProject: "scoped",
  canFillEducationForm: "scoped",
  canManageCycle: "scoped",
  canManageFileSharing: "scoped",
  canManageNotebook: "scoped",
  canManageSharing: "scoped",
  canReadBoardProject: "scoped",
  canReadCommentTarget: "scoped",
  canReadRecording: "scoped",
  canRecordInto: "scoped",
  canSeeForm: "scoped",
  canViewApplicantThread: "scoped",
  canViewFile: "scoped",
  canViewForms: "scoped",
  canViewMentorNote: "scoped",
  canViewMentorship: "scoped",
  getPageAccess: "scoped",
  getPageAccessBulk: "scoped",
  hasCycleAccess: "scoped",
  hasHiringAccess: "scoped",
  isCurrentTermInstructor: "scoped",
  isCycleAdmin: "scoped",
  isDomainLead: "scoped",
  isDomainLeadForCycle: "scoped",
  isInMemberAudience: "scoped",
  isInstructor: "scoped",
  isLabMentor: "scoped",
  isLeadOfDomain: "scoped",
  isOfferingManager: "scoped",
  isProjectMember: "scoped",
  isUploadKeyIssuedTo: "scoped",
  pairForParticipant: "scoped",
  requireCoreOrDomainLead: "scoped",
  requireEmsSource: "scoped",
  requireEnrollment: "scoped",
  requireProjectEditAccess: "scoped",

  requirePartner: "portal",
  requirePartnerAccount: "portal",
  requirePartnerCandidate: "portal",
  requirePartnerOrgAccess: "portal",
};

/** `getUserRoles()` fields, counted only in a handler that calls `getUserRoles`. */
export const ROLE_FIELDS: Record<string, Tier> = {
  isAdmin: "admin",
  isStaff: "admin",
  isCore: "core",
  canViewStaffing: "core",
  canViewForms: "scoped",
  isDomainLead: "scoped",
  isInstructor: "scoped",
  isInterviewer: "scoped",
  isCurrentMember: "currentMember",
  hasAlumniView: "currentMember",
  isLabMember: "labMember",
};

/** Helpers that authenticate something other than a signed-in session. */
export const CREDENTIAL_HELPERS: Record<string, Tier> = {
  authenticateApiKey: "apiKey",
  authenticateMcpRequest: "apiKey",
  requireRoomDisplay: "apiKey",
  verifyGithubSignature: "signature",
  verifyHmac: "signature",
  verifySlackSignature: "signature",
  verifyWalletAuthToken: "signature",
  verifyWalletToken: "signature",
};

/** Request headers that carry a shared secret compared on the server. */
export const SECRET_HEADERS = ["x-jobs-secret"] as const;

const known = new Set<string>([
  ...AUTHENTICATION_HELPERS,
  ...Object.keys(AUTHORIZATION_HELPERS),
  ...Object.keys(CREDENTIAL_HELPERS),
  "getUserRoles",
]);

export function isKnownHelper(name: string): boolean {
  return known.has(name);
}

function lookup(table: Record<string, Tier>, name: string): Tier | undefined {
  return Object.hasOwn(table, name) ? table[name] : undefined;
}

const credentialed = new Set<string>([...AUTHENTICATION_HELPERS, ...Object.keys(CREDENTIAL_HELPERS)]);

const rules = {
  isPrimitive: isKnownHelper,
  authenticates: (reach: Reach) => [...reach.calls].some((name) => credentialed.has(name)),
};

export function tiersOf(reach: Reach): Tier[] {
  const tiers = new Set<Tier>();
  if (reach.modules.size === 0) tiers.add("static");
  for (const name of reach.calls) {
    if ((AUTHENTICATION_HELPERS as readonly string[]).includes(name)) tiers.add("authenticated");
    const tier = lookup(AUTHORIZATION_HELPERS, name) ?? lookup(CREDENTIAL_HELPERS, name);
    if (tier) tiers.add(tier);
  }
  if (reach.calls.has("getUserRoles")) {
    for (const prop of reach.props) {
      const tier = lookup(ROLE_FIELDS, prop);
      if (tier) tiers.add(tier);
    }
  }
  if (SECRET_HEADERS.some((header) => reach.headers.has(header))) tiers.add("secret");
  return TIERS.filter((tier) => tiers.has(tier));
}

/** The first access decision a handler makes, which is the one that turns callers away. */
export function firstGate(reach: Reach): Tier | null {
  const readsRoles = reach.calls.has("getUserRoles");
  for (const name of reach.sequence) {
    const tier = lookup(AUTHORIZATION_HELPERS, name) ?? (readsRoles ? lookup(ROLE_FIELDS, name) : undefined);
    if (tier) return tier;
  }
  return null;
}

export function strongest(tiers: readonly Tier[]): Tier {
  return tiers.at(-1) ?? "none";
}

export type HandlerAccess = { key: string; file: string; kind: HandlerKind; tiers: Tier[]; reach: Reach };

export function handlerAccess(file: string, kind: HandlerKind): HandlerAccess | null {
  const reach = handlerReach(file, kind, rules);
  return reach ? { key: `${file}#${kind}`, file, kind, tiers: tiersOf(reach), reach } : null;
}

/** Guard-shaped names a handler calls that the tables above do not explain. Used in failure messages. */
export function unexplainedGuards(reach: Reach): string[] {
  return [...reach.calls].filter((name) => /^(require|guard|authenticate|authorize)[A-Z]?/.test(name) && !isKnownHelper(name)).sort();
}
