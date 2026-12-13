import { prisma } from "~/lib/db.server";
import { LEGACY_DOMAIN_ID } from "~/lib/prisma-shapes";
import { publicMediaUrl } from "./public-media";

// The public team directory on dali.website.
//
// SECURITY: the User model carries phone numbers, birthdays, ethnicity,
// dietary restrictions, NetIDs, and three email addresses. None of it may
// leave through this endpoint. Two defences, deliberately belt-and-braces:
//
//   1. `USER_PUBLIC_SELECT` below is an explicit allow-list. Never widen it,
//      and never replace it with a spread of a wider select — the Prisma
//      `select` is what actually stops the columns being read at all.
//   2. The `where` scopes to staffed members — anyone with a project or core
//      assignment — so applicants (User rows with no assignment) never appear.
//      This replaced an opt-in `publicProfile` flag that nothing maintained: it
//      was backfilled once for staffed members, so anyone added afterward was
//      silently invisible. Deriving membership from assignments stays current.
//
// The response shape matches dali.website's `TeamMember` interface
// (shared/api.ts) exactly, so its components needed no changes.

export type PublicTeamMember = {
  id: string;
  role: string;
  roles: string[];
  hiredRoles: string[];
  name: string;
  year: string;
  majorMinor: string;
  currentRole: string;
  termsInDali: string[];
  coreRoleNames: string[];
  profileImage: string;
  linkedinUrl: string;
};

const USER_PUBLIC_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  classYear: true,
  majors: true,
  photoUrl: true,
  linkedinUrl: true,
  membershipStatus: true,
  adminMembership: { select: { isStaff: true } },
  daliMember: { select: { id: true } },
  projectAssignments: {
    select: {
      domainId: true,
      domain: { select: { displayName: true } },
      term: { select: { code: true, sortKey: true } },
    },
  },
  coreAssignments: {
    select: {
      leadTitle: true,
      term: { select: { code: true, sortKey: true } },
    },
  },
} as const;

export async function listPublicTeam(): Promise<PublicTeamMember[]> {
  const users = await prisma.user.findMany({
    // Staffed members only — a project or core assignment. That's what puts
    // someone "on the team", and it keeps applicants (no assignments) out.
    where: {
      OR: [
        { projectAssignments: { some: { domainId: { not: LEGACY_DOMAIN_ID } } } },
        { coreAssignments: { some: { backfilled: false } } },
        { adminMembership: { isStaff: true } },
      ],
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: USER_PUBLIC_SELECT,
  });

  const ranked = users.map((u) => {
    const isStaff = u.adminMembership?.isStaff === true;
    const assignmentRoles = [
      ...new Set(
        [
          ...u.projectAssignments
            .filter((a) => a.domainId !== LEGACY_DOMAIN_ID)
            .map((a) => ({ name: a.domain.displayName, sortKey: a.term.sortKey })),
          ...u.coreAssignments.map((c) => ({ name: "Core", sortKey: c.term.sortKey })),
        ]
          .sort((a, b) => b.sortKey - a.sortKey)
          .map((r) => r.name),
      ),
    ];
    const roles = isStaff ? ["Staff"] : assignmentRoles;
    const coreRoleNames = isStaff ? [] : [
      ...new Set(
        u.coreAssignments
          .filter((c) => c.leadTitle)
          .sort((a, b) => b.term.sortKey - a.term.sortKey)
          .map((c) => c.leadTitle as string),
      ),
    ];
    const allTerms = [...u.projectAssignments, ...u.coreAssignments].map((a) => a.term);
    const termsInDali = [
      ...new Set(
        [...allTerms].sort((a, b) => a.sortKey - b.sortKey).map((t) => t.code),
      ),
    ];
    // Core titles outrank a domain when both exist — that's how the lab
    // introduces people, and how the Notion-backed page did it.
    const currentRole = coreRoleNames[0] ?? roles[0] ?? "";

    const group = isStaff ? 0 : u.daliMember && u.membershipStatus === "Active" ? 1 : 2;
    const lastTerm = Math.max(0, ...allTerms.map((t) => t.sortKey));

    const member: PublicTeamMember = {
      id: u.id,
      name: `${u.firstName} ${u.lastName}`.trim(),
      role: roles[0] ?? "",
      roles,
      // The old Notion source distinguished "hired for" from "worked as";
      // DALI OS has only the assignment record, so the two collapse.
      hiredRoles: roles,
      year: u.classYear ? String(u.classYear) : "",
      majorMinor: u.majors.join(", "),
      currentRole,
      termsInDali,
      coreRoleNames,
      profileImage: publicMediaUrl(u.photoUrl) ?? "",
      linkedinUrl: u.linkedinUrl ?? "",
    };
    return { member, group, lastTerm };
  });

  return ranked
    .sort((a, b) => a.group - b.group || (a.group === 2 ? b.lastTerm - a.lastTerm : 0))
    .map((r) => r.member);
}
