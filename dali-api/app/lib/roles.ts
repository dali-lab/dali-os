import { prisma } from "~/lib/db.server";
import { isAdminOnlyCycle } from "~/hiring/lib/applicant-groups";
import { elevatedRolesWithheld } from "~/lib/elevated-roles.server";
import { cachedForRequest } from "~/lib/request-cache";
import { cachedForTtl } from "~/lib/ttl-cache";
import type { AssignmentType, OfferingType } from "~/generated/prisma/client";
import { ACTIVE_LAB_MEMBER_WHERE } from "~/lib/prisma-shapes";

export function getAdminUserIdsFromEnv(): string[] {
  return (process.env.ADMIN_USER_IDS ?? "").split(",").filter(Boolean);
}

// True if the userId is in ADMIN_USER_IDS env. Exported so list-view loaders
// can OR this into their per-row isAdmin/isCore derivation without paying
// per-row getUserRoles() round-trips.
export function isAdminViaEnv(userId: string): boolean {
  if (elevatedRolesWithheld()) return false;
  return getAdminUserIdsFromEnv().includes(userId);
}

// Phase 2 rewrite: role flags derived from the new typed assignment tables
// (AdminMembership, CoreAssignment, DomainLeadAssignment) rather than the
// dropped DALIMember.roles[] enum. See specs/archive/V0_PLAN.md §"Identity model".
//
// API shape preserves field names where the value semantics still apply
// (`isCore`, `isAdmin`, `isDomainLead`) and renames `memberId` →
// `isLabMember` (boolean) since the new schema keys hiring FKs on userId
// directly — callers use `auth.user.sub` instead of indirecting through a
// DALIMember.id.

// ─── Service accounts ────────────────────────────────────────────────────────
// A service user has no member or role rows, so every check below sees nothing; the policy on its
// ServiceAccount is what grants the member-level read (and, for `project`, its one project).

type ServicePolicyInfo = { policy: "member_read" | "public_site" | "project"; projectId: string | null };

function serviceReadsLikeMember(account: { policy: string; disabledAt: Date | null }): boolean {
  return account.disabledAt === null && (account.policy === "member_read" || account.policy === "project");
}

export async function getServicePolicy(userId: string, request?: Request): Promise<ServicePolicyInfo | null> {
  const load = async () => {
    const row = await prisma.serviceAccount.findUnique({
      where: { userId },
      select: { policy: true, projectId: true, disabledAt: true },
    });
    return row && row.disabledAt === null ? { policy: row.policy, projectId: row.projectId } : null;
  };
  return request ? cachedForRequest(request, `servicePolicy:${userId}`, load) : load();
}

async function serviceUserReadsLikeMember(userId: string, request?: Request): Promise<boolean> {
  const info = await getServicePolicy(userId, request);
  return info !== null && (info.policy === "member_read" || info.policy === "project");
}

// ─── Bulk check (parallel queries) ───────────────────────────────────────────

export interface UserRoles {
  isLabMember: boolean;
  isCurrentMember: boolean;
  /** Core (current Spring-anchored cycle) or Admin. */
  isCore: boolean;
  isAdmin: boolean;
  isDomainLead: boolean;
  isInstructor: boolean;
  /** Interviewer on any cycle — mirrors the reviewer/interviewer sidebar convention. */
  isInterviewer: boolean;
  /**
   * Gets the alumni experience (the single-area sidebar, Connect as home,
   * the single notification feed). Reads the stored `User.membershipStatus`
   * (recomputed at transitions; see membership-status.ts), but authority wins
   * like it does for `tier()`: an alum who is currently Admin or Core is
   * working in the lab, so they keep the member view.
   */
  hasAlumniView: boolean;
  /**
   * Full-time staff — the strict subset of Admins who are professional
   * employees. Exempt from the student checklist (CE compliance, graduation,
   * onboarding). Backed by `AdminMembership.isStaff`, so `isStaff` always
   * implies `isAdmin`.
   */
  isStaff: boolean;
  /** Forms & Groups: Core, Admin, or Instructor. */
  canViewForms: boolean;
  /** Staffing, Intent to Work, Bids, Applications: Core or Admin. */
  canViewStaffing: boolean;
}

/**
 * Resolve all role flags for a user with one round of parallel queries.
 * Use this in layout loaders instead of calling individual checks separately.
 */
export async function getUserRoles(userId: string, request?: Request): Promise<UserRoles> {
  if (!request) return computeGetUserRoles(userId, request);
  return cachedForRequest(request, `getUserRoles:${userId}${elevatedRolesWithheld() ? ":withheld" : ""}`, () =>
    computeGetUserRoles(userId, request),
  );
}

async function computeGetUserRoles(userId: string, request?: Request): Promise<UserRoles> {
  const envIds = getAdminUserIdsFromEnv();

  const coreTermIds = await getCoreAccessTermIds(request);

  const [member, admin, core, domainLead, instructor, interviewer, userRow] = await Promise.all([
    prisma.dALIMember.findUnique({ where: { userId }, select: { id: true } }),
    prisma.adminMembership.findUnique({ where: { userId }, select: { id: true, isStaff: true } }),
    coreTermIds.length > 0
      ? prisma.coreAssignment.findFirst({
          where: { userId, termId: { in: coreTermIds } },
          select: { id: true },
        })
      : Promise.resolve(null),
    prisma.domainLeadAssignment.findFirst({
      where: { userId, ...(await activeDomainLeadWhere(request)) },
      select: { id: true },
    }),
    // Any InstructorAssignment (any term) signals instructor authority.
    prisma.instructorAssignment.findFirst({ where: { userId }, select: { id: true } }),
    prisma.cycleInterviewer.findFirst({ where: { userId }, select: { id: true } }),
    // Stored, authoritative membership status — one indexed column, no
    // derivation. See membership-status.ts for how it's kept current.
    prisma.user.findUnique({
      where: { id: userId },
      select: { membershipStatus: true, serviceAccount: { select: { policy: true, disabledAt: true } } },
    }),
  ]);

  if (userRow?.serviceAccount) {
    const reads = serviceReadsLikeMember(userRow.serviceAccount);
    return {
      isLabMember: reads,
      isCurrentMember: reads,
      isCore: false,
      isAdmin: false,
      isDomainLead: false,
      isInstructor: false,
      isInterviewer: false,
      hasAlumniView: false,
      isStaff: false,
      canViewForms: false,
      canViewStaffing: false,
    };
  }

  const withheld = elevatedRolesWithheld();
  const isAdminVal = !withheld && (admin !== null || envIds.includes(userId));
  const isCoreVal = !withheld && core !== null;
  const isInstructorVal = !withheld && instructor !== null;

  return {
    isLabMember: member !== null,
    isCurrentMember: member !== null && (userRow?.membershipStatus === "Active" || isAdminVal || isCoreVal),
    // Admins are a superset of Core for access purposes.
    isCore: isAdminVal || isCoreVal,
    isAdmin: isAdminVal,
    isDomainLead: !withheld && domainLead !== null,
    isInstructor: isInstructorVal,
    isInterviewer: !withheld && interviewer !== null,
    hasAlumniView: userRow?.membershipStatus === "Alumni" && !isAdminVal && !isCoreVal,
    isStaff: !withheld && admin?.isStaff === true,
    canViewForms: isAdminVal || isCoreVal || isInstructorVal,
    canViewStaffing: isAdminVal || isCoreVal,
  };
}

/**
 * Label for an instructor post. "Instructor" on its own says nothing about what
 * someone teaches — a member can hold several at once, and on a timesheet they
 * bill separately — so the offering's own name leads and the kind qualifies it,
 * matching the `Project (Level)` shape used elsewhere.
 */
export function instructorRoleLabel(type: OfferingType, title: string): string {
  return `${title} (${type} Instructor)`;
}

/**
 * How a project assignment reads to a person, rather than as a level code.
 * Names the domain the person was staffed in on that assignment row — a
 * designer reads "Evergreen UI/UX Design", not "Evergreen Developer" — which
 * also tells apart the rows of someone staffed in several domains on one
 * project. The ladder (schema.prisma `Level`) is P1 Learner / P2 Doer /
 * P3 Mentor, so P3 appends "Mentor" instead of showing "(P3)".
 */
export function projectRoleLabel(
  projectName: string,
  domainName: string,
  level: string,
): string {
  return `${projectName} ${domainName}${level === "P3" ? " Mentor" : ""}`;
}

/**
 * A Core post reads by its own title — "Education Lead", not "Core — Education
 * Lead". The prefix restated the assignment type the picker already groups by.
 * Untitled Core assignments keep the bare "Core".
 */
export function coreRoleLabel(leadTitle: string | null): string {
  return leadTitle || "Core";
}

// ─── Concrete role instances (Timesheet / calendar role attribution) ────────

export interface RoleInstance {
  assignmentType: AssignmentType;
  /** The concrete assignment row's id — stored as TimeEntry.roleRefId. */
  roleRefId: string;
  label: string;
  /** Only set for assignmentType === "Project" — lets callers keep project-grouped display/export logic. */
  projectId?: string;
}

/**
 * Resolve the concrete paid roles a user currently holds — one entry per
 * ProjectAssignment/CoreAssignment/InstructorAssignment/DomainLeadAssignment
 * row plus any CustomHire, term-scoped like `currentTermMemberWhere()`.
 * AdminMembership is excluded: Admin is an access grant, not a paid post.
 * Unlike `getUserRoles` (which only returns boolean flags), this is the
 * source for "which role is this timesheet entry for" pickers — no separate
 * synced table, resolved at query time against the live assignment tables
 * (mirrors the JobCodeLookup convention).
 */
export async function getUserRoleInstances(
  userId: string,
  termId?: string,
  request?: Request,
): Promise<RoleInstance[]> {
  const term = termId ? { id: termId } : await currentTerm(request);

  const [
    projectAssignments,
    coreAssignments,
    instructorAssignments,
    domainLeadAssignments,
    customHires,
  ] = await Promise.all([
      term
        ? prisma.projectAssignment.findMany({
            where: { userId, termId: term.id },
            select: {
              id: true,
              projectId: true,
              level: true,
              project: { select: { name: true } },
              domain: { select: { displayName: true } },
            },
          })
        : Promise.resolve([]),
      term
        ? prisma.coreAssignment.findMany({
            where: { userId, termId: term.id },
            select: { id: true, leadTitle: true },
          })
        : Promise.resolve([]),
      prisma.instructorAssignment.findMany({
        where: { userId, ...(term ? { termId: term.id } : {}) },
        select: { id: true, offering: { select: { title: true, type: true } } },
      }),
      term
        ? prisma.domainLeadAssignment.findMany({
            where: { userId, termId: term.id },
            select: { id: true, domain: { select: { displayName: true } } },
          })
        : Promise.resolve([]),
      // Not term-scoped: a member's outside job doesn't follow DALI's calendar,
      // and nothing here knows when it started or ended.
      prisma.customHire.findMany({
        where: { userId, archivedAt: null },
        select: { id: true, label: true },
        orderBy: { label: "asc" },
      }),
    ]);

  const roles: RoleInstance[] = [];

  for (const pa of projectAssignments) {
    roles.push({
      assignmentType: "Project",
      roleRefId: pa.id,
      label: projectRoleLabel(pa.project.name, pa.domain.displayName, pa.level),
      projectId: pa.projectId,
    });
  }
  for (const ca of coreAssignments) {
    roles.push({
      assignmentType: "Core",
      roleRefId: ca.id,
      label: coreRoleLabel(ca.leadTitle),
    });
  }
  for (const ia of instructorAssignments) {
    roles.push({
      assignmentType: "Instructor",
      roleRefId: ia.id,
      label: instructorRoleLabel(ia.offering.type, ia.offering.title),
    });
  }
  for (const dla of domainLeadAssignments) {
    roles.push({
      assignmentType: "DomainLead",
      roleRefId: dla.id,
      label: `Domain Lead — ${dla.domain.displayName}`,
    });
  }
  // Admin is deliberately absent: it's an access grant, not a post anyone is
  // hired into, so it isn't something hours are billed against. Existing
  // entries that reference an AdminMembership still resolve their label via
  // getRoleLabel — this only stops it being offered for new attribution.
  //
  // Last: DALI roles are what most entries attribute to, so they stay at the
  // top of the picker.
  for (const ch of customHires) {
    roles.push({ assignmentType: "Custom", roleRefId: ch.id, label: ch.label });
  }

  return roles;
}

/**
 * Validate that `roleRefId` is a real assignment row of the given type
 * belonging to `userId`, before writing it onto a TimeEntry.
 * Returns null if not found/not owned. For assignmentType === "Project",
 * also resolves the underlying projectId so callers can keep it denormalized
 * on the write (see TimeEntry.projectId).
 */
export async function resolveRoleRef(
  userId: string,
  assignmentType: AssignmentType,
  roleRefId: string,
): Promise<{ projectId: string | null } | null> {
  switch (assignmentType) {
    case "Project": {
      const row = await prisma.projectAssignment.findFirst({
        where: { id: roleRefId, userId },
        select: { projectId: true },
      });
      return row ? { projectId: row.projectId } : null;
    }
    case "Core": {
      const row = await prisma.coreAssignment.findFirst({
        where: { id: roleRefId, userId },
        select: { id: true },
      });
      return row ? { projectId: null } : null;
    }
    case "Instructor": {
      const row = await prisma.instructorAssignment.findFirst({
        where: { id: roleRefId, userId },
        select: { id: true },
      });
      return row ? { projectId: null } : null;
    }
    case "DomainLead": {
      const row = await prisma.domainLeadAssignment.findFirst({
        where: { id: roleRefId, userId },
        select: { id: true },
      });
      return row ? { projectId: null } : null;
    }
    case "Admin": {
      const row = await prisma.adminMembership.findFirst({
        where: { id: roleRefId, userId },
        select: { id: true },
      });
      return row ? { projectId: null } : null;
    }
    case "Custom": {
      // Archived hires are rejected for new writes — they're gone from the
      // picker, so an id for one arriving here is stale client state.
      const row = await prisma.customHire.findFirst({
        where: { id: roleRefId, userId, archivedAt: null },
        select: { id: true },
      });
      return row ? { projectId: null } : null;
    }
  }
}

export type RoleTerm = { code: string; sortKey: number };

/**
 * Display label and term for a specific assignment row, regardless of term.
 * Callers must already have scoped the row to its owner; this does not
 * re-check ownership. Returns null if the row no longer exists.
 */
export async function describeRole(
  assignmentType: AssignmentType,
  roleRefId: string,
): Promise<{ label: string; term: RoleTerm | null } | null> {
  const term = { select: { code: true, sortKey: true } } as const;
  switch (assignmentType) {
    case "Project": {
      const row = await prisma.projectAssignment.findUnique({
        where: { id: roleRefId },
        select: {
          level: true,
          project: { select: { name: true } },
          domain: { select: { displayName: true } },
          term,
        },
      });
      return row
        ? { label: projectRoleLabel(row.project.name, row.domain.displayName, row.level), term: row.term }
        : null;
    }
    case "Core": {
      const row = await prisma.coreAssignment.findUnique({
        where: { id: roleRefId },
        select: { leadTitle: true, term },
      });
      return row ? { label: coreRoleLabel(row.leadTitle), term: row.term } : null;
    }
    case "Instructor": {
      const row = await prisma.instructorAssignment.findUnique({
        where: { id: roleRefId },
        select: { offering: { select: { title: true, type: true } }, term },
      });
      return row
        ? { label: instructorRoleLabel(row.offering.type, row.offering.title), term: row.term }
        : null;
    }
    case "DomainLead": {
      const row = await prisma.domainLeadAssignment.findUnique({
        where: { id: roleRefId },
        select: { domain: { select: { displayName: true } }, term },
      });
      return row ? { label: `Domain Lead — ${row.domain.displayName}`, term: row.term } : null;
    }
    case "Admin": {
      const row = await prisma.adminMembership.findUnique({
        where: { id: roleRefId },
        select: { id: true },
      });
      return row ? { label: "Admin", term: null } : null;
    }
    case "Custom": {
      // Archived hires still resolve — past entries keep their label.
      const row = await prisma.customHire.findUnique({
        where: { id: roleRefId },
        select: { label: true },
      });
      return row ? { label: row.label, term: null } : null;
    }
  }
}

export async function getRoleLabel(
  assignmentType: AssignmentType,
  roleRefId: string,
): Promise<string | null> {
  return (await describeRole(assignmentType, roleRefId))?.label ?? null;
}

// ─── Individual checks (for route-level guards) ──────────────────────────────

/**
 * Core (active Spring-anchored cycle) or Admin. Cycle = the most recent
 * Spring through the following Winter; during Spring elections, the prior
 * cycle remains active for the handoff. If the Term table is empty
 * (e.g. seed hasn't run), Admin is the only path that passes.
 */
export async function isLabMember(userId: string, request?: Request): Promise<boolean> {
  if (request) {
    return cachedForRequest(request, `isLabMember:${userId}`, () => computeIsLabMember(userId, request));
  }
  return computeIsLabMember(userId);
}

async function computeIsLabMember(userId: string, request?: Request): Promise<boolean> {
  const member = await prisma.dALIMember.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (member !== null) return true;
  return serviceUserReadsLikeMember(userId, request);
}

export async function isCurrentMember(userId: string, request?: Request): Promise<boolean> {
  if (request) {
    const key = `isCurrentMember:${userId}${elevatedRolesWithheld() ? ":withheld" : ""}`;
    return cachedForRequest(request, key, () => computeIsCurrentMember(userId, request));
  }
  return computeIsCurrentMember(userId);
}

async function computeIsCurrentMember(userId: string, request?: Request): Promise<boolean> {
  const user = await prisma.user.findFirst({
    where: { id: userId, daliMember: { isNot: null } },
    select: { membershipStatus: true },
  });
  if (user?.membershipStatus === "Active") return true;
  if (user) return isCore(userId, request);
  return serviceUserReadsLikeMember(userId, request);
}

/** Core (or Admin). Pass `request` to memoize per navigation — see `isLabMember`. */
export async function isCore(userId: string, request?: Request): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  if (request) {
    return cachedForRequest(request, `isCore:${userId}`, () => computeIsCore(userId, request));
  }
  return computeIsCore(userId);
}

async function computeIsCore(userId: string, request?: Request): Promise<boolean> {
  const envIds = getAdminUserIdsFromEnv();
  if (envIds.includes(userId)) return true;
  const admin = await prisma.adminMembership.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (admin !== null) return true;
  const coreTermIds = await getCoreAccessTermIds(request);
  if (coreTermIds.length === 0) return false;
  const core = await prisma.coreAssignment.findFirst({
    where: { userId, termId: { in: coreTermIds } },
    select: { id: true },
  });
  return core !== null;
}

/** Admin: elevated access (student leads or full-time staff). */
export async function isAdmin(userId: string): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  const envIds = getAdminUserIdsFromEnv();
  if (envIds.includes(userId)) return true;
  const row = await prisma.adminMembership.findUnique({
    where: { userId },
    select: { id: true },
  });
  return row !== null;
}

/**
 * Staff: the strict subset of Admins who are full-time professional employees.
 * Exempt from the student checklist (CE compliance, graduation, onboarding).
 * Reads `AdminMembership.isStaff`, so a true result always implies `isAdmin`.
 * Env-only admins have no row and are therefore never staff.
 */
export async function isStaff(userId: string): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  const row = await prisma.adminMembership.findUnique({
    where: { userId },
    select: { isStaff: true },
  });
  return row?.isStaff === true;
}

/** Instructor: has at least one InstructorAssignment (any term). */
export async function isInstructor(userId: string): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  const row = await prisma.instructorAssignment.findFirst({
    where: { userId },
    select: { id: true },
  });
  return row !== null;
}

/**
 * Forms & Groups gate: Core, Admin, or Instructor. (`isCore` already covers
 * Core + Admin; Instructors are added on top.)
 */
export async function canViewForms(userId: string, request?: Request): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  if (!request) return computeCanViewForms(userId, request);
  return cachedForRequest(request, `canViewForms:${userId}`, () =>
    computeCanViewForms(userId, request),
  );
}

async function computeCanViewForms(userId: string, request?: Request): Promise<boolean> {
  if (await isCore(userId, request)) return true;
  return isInstructor(userId);
}

/**
 * Staffing / Intent to Work / Bids / Applications gate: Core or Admin.
 * Same membership set as `isCore` today — named separately so the staffing
 * access policy can diverge later.
 */
export async function canViewStaffing(userId: string, request?: Request): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  if (!request) return isCore(userId, request);
  return cachedForRequest(request, `canViewStaffing:${userId}`, () => isCore(userId, request));
}

/**
 * The one rule for which DomainLeadAssignment rows carry authority: a row for
 * the current term, or a row for the term before it while that domain has no
 * lead for the current term yet (so last term's leads keep working through the
 * break and the first days of a term, until their successors are named).
 */
export async function activeDomainLeadWhere(request?: Request) {
  const term = await currentTerm(request);
  if (!term) return { termId: { in: [] as string[] } };
  const previous = await cachedForTtl(`term:before:${term.id}`, TERM_CACHE_TTL_MS, () =>
    prisma.term.findFirst({
      where: { sortKey: { lt: term.sortKey } },
      orderBy: { sortKey: "desc" },
      select: { id: true },
    }),
  );
  if (!previous) return { termId: term.id };
  return {
    OR: [
      { termId: term.id },
      { termId: previous.id, domain: { domainLeadAssignments: { none: { termId: term.id } } } },
    ],
  };
}

/** Domain ids the user leads right now, per `activeDomainLeadWhere`. */
export async function leadDomainIds(userId: string, request?: Request): Promise<string[]> {
  if (elevatedRolesWithheld()) return [];
  const rows = await prisma.domainLeadAssignment.findMany({
    where: { userId, ...(await activeDomainLeadWhere(request)) },
    select: { domainId: true },
    distinct: ["domainId"],
  });
  return rows.map((r) => r.domainId);
}

export async function isLeadOfDomain(userId: string, domainId: string, request?: Request): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  const row = await prisma.domainLeadAssignment.findFirst({
    where: { userId, domainId, ...(await activeDomainLeadWhere(request)) },
    select: { id: true },
  });
  return row !== null;
}

export async function isDomainLead(userId: string, request?: Request): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  const row = await prisma.domainLeadAssignment.findFirst({
    where: { userId, ...(await activeDomainLeadWhere(request)) },
    select: { id: true },
  });
  return row !== null;
}

/** A Lab members cycle: hires into Core, so it is Admin-run (see isAdminOnlyCycle). */
export async function isCoreCycle(cycleId: string): Promise<boolean> {
  const cycle = await prisma.applicationCycle.findUnique({
    where: { id: cycleId },
    select: { applicants: true },
  });
  return cycle ? isAdminOnlyCycle(cycle.applicants) : false;
}

/**
 * The "hiring lead" (create/manage/decide) authority for a single cycle.
 * Normally Core membership, but Core cycles restrict it to Admins — plain Core
 * members (e.g. those not graduating, so not seeded into the reviewer pool) get
 * NO privileged access to Core-cycle applications. Assigned reviewers/
 * interviewers are handled separately by hasCycleAccess; this is the elevated
 * tier used to gate creation, setup, decisions, and cross-reviewer edits.
 */
export async function isCycleAdmin(userId: string, cycleId: string): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  if (await isAdmin(userId)) return true;
  if (await isCoreCycle(cycleId)) return false;
  return isCore(userId);
}

/**
 * Domain-lead authority scoped to a single cycle. Domain leads have blanket
 * authority over Students/Interns cycles, but NOT over Lab members (Core) cycles — whose
 * applicants are current lab members, so those are restricted to Admins and the
 * cycle's assigned reviewers/interviewers. Use this instead of the bare
 * `isDomainLead` on any surface that reads or acts on a specific cycle's
 * applications.
 */
export async function isDomainLeadForCycle(userId: string, cycleId: string): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  if (!(await isDomainLead(userId))) return false;
  return !(await isCoreCycle(cycleId));
}

// ─── Tier resolution ─────────────────────────────────────────────────────────

export type Tier =
  | "Admin"
  | "Core"
  | "Member"
  | "Alumni"
  | "Partner"
  | "Student";

/**
 * Resolve a user's single canonical tier for display. Authority checks win
 * first (a former member who is now Admin/Core keeps that label); otherwise a
 * lab member reads their stored `membershipStatus` (Active → Member, Alumni →
 * Alumni). Reads no engagement tables — the Member/Alumni split is the stored
 * status, not an assignment lookup.
 */
export async function tier(userId: string): Promise<Tier> {
  if (await isAdmin(userId)) return "Admin";
  if (await isCore(userId)) return "Core";

  const [userRow, contact] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { membershipStatus: true, daliMember: { select: { id: true } } },
    }),
    prisma.partnerContact.findUnique({ where: { userId }, select: { id: true } }),
  ]);

  if (userRow?.daliMember) {
    return userRow.membershipStatus === "Alumni" ? "Alumni" : "Member";
  }
  if (contact !== null) return "Partner";
  return "Student";
}

/**
 * Whether the user is staffed on a project — a ProjectAssignment row for that
 * project in any term (past contributors keep access). Used to grant
 * content-edit access to the project hub; scope/domain settings stay Core/Admin.
 */
export async function isProjectMember(
  userId: string,
  projectId: string,
  request?: Request,
): Promise<boolean> {
  if (request) {
    return cachedForRequest(request, `isProjectMember:${userId}:${projectId}`, () =>
      computeIsProjectMember(userId, projectId, request),
    );
  }
  return computeIsProjectMember(userId, projectId);
}

async function computeIsProjectMember(userId: string, projectId: string, request?: Request): Promise<boolean> {
  const row = await prisma.projectAssignment.findFirst({
    where: { userId, projectId },
    select: { id: true },
  });
  if (row !== null) return true;
  const service = await getServicePolicy(userId, request);
  return service?.policy === "project" && service.projectId === projectId;
}

/**
 * Lab-membership gate. Returns the DALIMember row (thin marker — just
 * `{ id, userId, createdAt, updatedAt }`) if the user is a member, null
 * otherwise. The row is now a presence-only marker; callers should not
 * read display fields from it.
 */
export async function findMemberRecord(userId: string) {
  return prisma.dALIMember.findUnique({ where: { userId } });
}

// ─── Term helper ─────────────────────────────────────────────────────────────

/**
 * Resolves the current Term. If now() falls between terms (e.g. the week
 * between Spring's endDate and Summer's startDate), returns the next
 * upcoming Term so role-checks don't briefly drop members to "Alumni".
 * Returns null only if the Term table is empty (i.e. v0-reference seed
 * hasn't run).
 */
// Term rows change only at seed time, so the calendar lookups below sit behind
// a short process-local TTL: a 60s-stale read at the exact term rollover is
// harmless, and it removes a Postgres round-trip from every navigation.
const TERM_CACHE_TTL_MS = 60_000;

export async function currentTerm(request?: Request) {
  if (!request) return computeCurrentTerm();
  return cachedForRequest(request, "currentTerm", () => computeCurrentTerm());
}

function computeCurrentTerm() {
  return cachedForTtl("term:current", TERM_CACHE_TTL_MS, computeCurrentTermUncached);
}

async function computeCurrentTermUncached() {
  const now = new Date();
  const active = await prisma.term.findFirst({
    where: { startDate: { lte: now }, endDate: { gte: now } },
    orderBy: { sortKey: "desc" },
  });
  if (active) return active;
  return prisma.term.findFirst({
    where: { startDate: { gt: now } },
    orderBy: { sortKey: "asc" },
  });
}

/** The first term that hasn't started yet, by sortKey. Unlike `currentTerm()`
 *  it never rolls forward in a break, so "the term after" stays unambiguous. */
export async function nextTerm(now = new Date()) {
  return prisma.term.findFirst({
    where: { startDate: { gt: now } },
    orderBy: { sortKey: "asc" },
  });
}

/**
 * Strict variant of `currentTerm()`: returns the Term whose
 * [startDate, endDate] window contains now, or null if now falls in the
 * inter-term gap. No roll-forward to the next upcoming term. Use this when
 * the call site must fail closed between terms (e.g. intern eligibility).
 */
export async function currentTermStrict(request?: Request) {
  if (!request) return computeCurrentTermStrict();
  return cachedForRequest(request, "currentTermStrict", () => computeCurrentTermStrict());
}

function computeCurrentTermStrict() {
  return cachedForTtl("term:currentStrict", TERM_CACHE_TTL_MS, computeCurrentTermStrictUncached);
}

async function computeCurrentTermStrictUncached() {
  const now = new Date();
  return prisma.term.findFirst({
    where: { startDate: { lte: now }, endDate: { gte: now } },
    orderBy: { sortKey: "desc" },
  });
}

// A resolved Term row (whatever shape `findFirst` returns for the Term model).
type TermRow = NonNullable<Awaited<ReturnType<typeof computeCurrentTermStrict>>>;

/**
 * Where "now" sits relative to the term calendar:
 * - `in-term`  — inside some term's [startDate, endDate] window.
 * - `break`    — between terms; `previous` just ended and/or `next` hasn't
 *                started (either may be null at the very edges of history).
 * - `no-terms` — the Term table is empty (v0 seed hasn't run).
 *
 * Unlike `currentTerm()` (which rolls forward to the next term so role-checks
 * don't drop members to Alumni), this distinguishes a real break so surfaces
 * like the mentorship hub can pause "you owe a note" nudges instead of
 * reporting them against a term that hasn't begun.
 */
export type TermPhase =
  | { state: "in-term"; term: TermRow }
  | { state: "break"; previous: TermRow | null; next: TermRow | null }
  | { state: "no-terms" };

async function computeCurrentTermPhase(): Promise<TermPhase> {
  const now = new Date();
  const active = await prisma.term.findFirst({
    where: { startDate: { lte: now }, endDate: { gte: now } },
    orderBy: { sortKey: "desc" },
  });
  if (active) return { state: "in-term", term: active };
  const [previous, next] = await Promise.all([
    prisma.term.findFirst({
      where: { endDate: { lt: now } },
      orderBy: { sortKey: "desc" },
    }),
    prisma.term.findFirst({
      where: { startDate: { gt: now } },
      orderBy: { sortKey: "asc" },
    }),
  ]);
  if (!previous && !next) return { state: "no-terms" };
  return { state: "break", previous, next };
}

export async function currentTermPhase(request?: Request): Promise<TermPhase> {
  if (!request) return computeCurrentTermPhase();
  return cachedForRequest(request, "currentTermPhase", () =>
    computeCurrentTermPhase(),
  );
}

/**
 * Prisma `where` predicate for "current lab members" — Users with a DALIMember
 * row who have not graduated and are active in the current term. Use this in
 * directory / picker endpoints that should exclude alumni and applicants (e.g.
 * calendar attendee picker, announcements recipient picker, hiring
 * reviewer/interviewer picker).
 *
 * Alumni are excluded by the stored membershipStatus, not by the term clause.
 * Term activity alone was never enough: assignment rows are never deleted, so
 * a member who graduates mid-term keeps this term's rows (and with no current
 * term the clause disappears entirely, admitting every alumnus the lab ever
 * had).
 *
 * "Active this term" matches the canonical Members page (`members.tsx`): a
 * CoreAssignment OR a project assignment for the current term. If there is no
 * current term at all (empty Term table), the predicate degrades to "any
 * current lab member" rather than returning nothing.
 */
export async function currentTermMemberWhere(request?: Request) {
  const term = await currentTerm(request);
  if (!term) return { ...ACTIVE_LAB_MEMBER_WHERE };
  return {
    ...ACTIVE_LAB_MEMBER_WHERE,
    OR: [
      { coreAssignments: { some: { termId: term.id } } },
      { projectAssignments: { some: { termId: term.id } } },
    ],
  };
}

// Core rows exist for every term served, including the outgoing cohort's Spring
// handoff term, so access is "holds a row for the current term".
export async function getCoreAccessTermIds(request?: Request): Promise<string[]> {
  const term = await currentTerm(request);
  return term ? [term.id] : [];
}

// ─── Staffing-board access ───────────────────────────────────────────────────

/**
 * Allowed to read + modify the staffing board: any Core member (admins, or
 * anyone with a current-term CoreAssignment). Previously this was narrowed to
 * Core members whose leadTitle contained "staffing", but every Core member who
 * can view the board should also be able to manage it — same membership set as
 * `isCore`, so the board's view + mutate gates align.
 */
export async function canManageStaffing(userId: string, request?: Request): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  if (!request) return isCore(userId, request);
  return cachedForRequest(request, `canManageStaffing:${userId}`, () => isCore(userId, request));
}

// ─── Mentor-collective access ────────────────────────────────────────────────

/**
 * Lab-mentor gate: true if the user is an active mentor anywhere in the lab
 * for the given term. Used as the area gate for `/mentorship` (hub, browse,
 * notes) — mentees are excluded. Past this gate every lab mentor reads all
 * notes/pairs lab-wide; see `mentorship/lib/visibility`. Editing stays narrow
 * (a note's author or Core; pairs are Core-only).
 *
 * Returns true if the user has, for the given term, ANY of:
 *   - a P3-level ProjectAssignment
 *   - a DomainLeadAssignment
 *   - a CoreAssignment (Core members are mentor-shaped by definition)
 *   - PM-domain DomainEligibility at level P3, AND any current-term role
 *     (DomainEligibility is monotonic / term-independent, so PM Mentors must
 *     have *some* current-term activity to count as actively mentoring)
 *
 * If `termId` is omitted, resolves to the current term. If there is no
 * current term (empty Term table), returns false.
 */
export async function isLabMentor(
  userId: string,
  termId?: string,
  request?: Request,
): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  if (!request) return computeIsLabMentor(userId, termId, request);
  return cachedForRequest(request, `isLabMentor:${userId}:${termId ?? ""}`, () =>
    computeIsLabMentor(userId, termId, request),
  );
}

async function computeIsLabMentor(
  userId: string,
  termId?: string,
  request?: Request,
): Promise<boolean> {
  let resolvedTermId = termId;
  if (!resolvedTermId) {
    const term = await currentTerm(request);
    if (!term) return false;
    resolvedTermId = term.id;
  }

  const [p3Project, domainLead, core, pmEligibility] = await Promise.all([
    prisma.projectAssignment.findFirst({
      where: { userId, termId: resolvedTermId, level: "P3" },
      select: { id: true },
    }),
    prisma.domainLeadAssignment.findFirst({
      where: { userId, termId: resolvedTermId },
      select: { id: true },
    }),
    prisma.coreAssignment.findFirst({
      where: { userId, termId: resolvedTermId },
      select: { id: true },
    }),
    prisma.domainEligibility.findFirst({
      where: { userId, level: "P3", domain: { code: "PM" } },
      select: { id: true },
    }),
  ]);

  if (p3Project || domainLead || core) return true;

  if (pmEligibility) {
    // PM Mentor: DomainEligibility is monotonic, so confirm any current-term
    // role assignment before counting them as actively mentoring.
    const anyTermRole = await prisma.user.findFirst({
      where: {
        id: userId,
        OR: [
          { projectAssignments: { some: { termId: resolvedTermId } } },
          { coreAssignments: { some: { termId: resolvedTermId } } },
          { domainLeadAssignmentsAsUser: { some: { termId: resolvedTermId } } },
          { instructorAssignments: { some: { termId: resolvedTermId } } },
        ],
      },
      select: { id: true },
    });
    if (anyTermRole) return true;
  }

  return false;
}

// ─── Cycle-scoped access ─────────────────────────────────────────────────────

/**
 * Check whether a user may read cycle-scoped hiring data.
 * Admins pass for every cycle. For Standard/Fellowship cycles, Core members
 * (hiring leads) and domain leads also pass. Core cycles are stricter — their
 * applicants are current lab members, so beyond Admins only the cycle's assigned
 * CycleReviewers/CycleInterviewers pass (plain Core membership and domain-lead
 * status grant nothing). Everyone else passes only via a reviewer/interviewer
 * assignment on the cycle.
 */
export async function hasCycleAccess(userId: string, cycleId: string): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  const roles = await getUserRoles(userId);
  if (roles.isAdmin) return true;
  if (!roles.isLabMember) return false;

  // Non-Core cycles: hiring leads (Core) and domain leads see everything. Core
  // cycles skip this — they fall through to the assignment check below.
  if (!(await isCoreCycle(cycleId)) && (roles.isCore || roles.isDomainLead)) return true;

  const [reviewer, interviewer] = await Promise.all([
    prisma.cycleReviewer.findFirst({
      where: { userId, applicationCycleId: cycleId },
      select: { id: true },
    }),
    prisma.cycleInterviewer.findFirst({
      where: { userId, applicationCycleId: cycleId },
      select: { id: true },
    }),
  ]);
  return reviewer !== null || interviewer !== null;
}
