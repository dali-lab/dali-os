import { prisma } from "~/lib/db.server";
import { currentTerm, getAdminUserIdsFromEnv } from "~/lib/roles";
import { listActiveCoreMembers } from "~/lib/core-members.server";
import { currentTermInstructorIds } from "~/projects/lib/education-board.server";
import { assignableAssignments, type BoardStoryOwner } from "~/projects/lib/task-board";
import { fullName } from "~/lib/display";
import { USER_NAME_PHOTO_SELECT } from "~/lib/prisma-shapes";
import { resolvePhotoUrl } from "~/lib/photo";

export type TeamSource = "term" | "latest-term" | "core" | "education" | "none";

export type ProjectTeam = {
  kind: string;
  memberIds: Set<string>;
  source: TeamSource;
  domainByUserId?: Map<string, string>;
};

async function standardTeam(projectId: string, request?: Request): Promise<ProjectTeam> {
  const [term, assignments] = await Promise.all([
    currentTerm(request),
    prisma.projectAssignment.findMany({
      where: { projectId },
      select: { userId: true, domainId: true, termId: true, term: { select: { sortKey: true } } },
    }),
  ]);
  const staffed = assignableAssignments(assignments, term?.id ?? null);
  const usedTermId = staffed[0]?.termId ?? null;
  const mentorTermId = usedTermId ?? term?.id ?? null;
  const mentors = mentorTermId
    ? await prisma.externalMentor.findMany({
        where: { projectId, staffingCycle: { termId: mentorTermId } },
        select: { userId: true },
      })
    : [];
  const memberIds = new Set<string>([...staffed.map((a) => a.userId), ...mentors.map((m) => m.userId)]);
  return {
    kind: "Standard",
    memberIds,
    domainByUserId: new Map(staffed.map((a) => [a.userId, a.domainId] as const).reverse()),
    source: !usedTermId ? "none" : usedTermId !== term?.id ? "latest-term" : "term",
  };
}

async function coreAndAdminIds(request?: Request): Promise<string[]> {
  const [core, admins] = await Promise.all([
    listActiveCoreMembers(request),
    prisma.adminMembership.findMany({ select: { userId: true } }),
  ]);
  return [...core.map((m) => m.userId), ...admins.map((a) => a.userId), ...getAdminUserIdsFromEnv()];
}

export async function resolveProjectTeam(
  projectId: string,
  opts: { request?: Request } = {},
): Promise<ProjectTeam> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { kind: true } });
  const kind: string = project?.kind ?? "Standard";
  switch (kind) {
    case "Standard":
      return standardTeam(projectId, opts.request);
    case "CoreBoard":
    case "AlumniOutreach":
      return { kind, memberIds: new Set(await coreAndAdminIds(opts.request)), source: "core" };
    case "EducationBoard": {
      const [instructors, core] = await Promise.all([
        currentTermInstructorIds(opts.request),
        coreAndAdminIds(opts.request),
      ]);
      return { kind, memberIds: new Set([...instructors, ...core]), source: "education" };
    }
    default:
      return { kind, memberIds: new Set(), source: "none" };
  }
}

export async function offTeamUserIds(
  projectId: string,
  userIds: readonly string[],
  opts: { request?: Request } = {},
): Promise<string[]> {
  if (userIds.length === 0) return [];
  const team = await resolveProjectTeam(projectId, opts);
  if (team.source === "none") return [];
  return userIds.filter((id) => !team.memberIds.has(id));
}

export class OffTeamError extends Error {
  status = 400 as const;
  constructor(readonly role: "assignee" | "owner") {
    super(role === "owner" ? "Owner must be on the project team." : "Assignees must be on the project team.");
    this.name = "OffTeamError";
  }
}

export async function assertOwnerOnTeam(
  projectId: string,
  ownerId: string | null | undefined,
  opts: { request?: Request; currentOwnerId?: string | null } = {},
): Promise<void> {
  if (!ownerId || ownerId === opts.currentOwnerId) return;
  if ((await offTeamUserIds(projectId, [ownerId], { request: opts.request })).length > 0) {
    throw new OffTeamError("owner");
  }
}

export async function ownerIfOnTeam(
  projectId: string,
  userId: string,
  opts: { request?: Request } = {},
): Promise<string | null> {
  return (await offTeamUserIds(projectId, [userId], opts)).length > 0 ? null : userId;
}

type PersonRow = { id: string; firstName: string | null; lastName: string | null; photoUrl: string | null };

async function toPerson(user: PersonRow): Promise<BoardStoryOwner> {
  return { id: user.id, name: fullName(user), image: await resolvePhotoUrl(user.photoUrl) };
}

export async function personSummary(user: PersonRow | null): Promise<BoardStoryOwner | null> {
  return user ? toPerson(user) : null;
}

export async function teamPeople(ids: Iterable<string>): Promise<BoardStoryOwner[]> {
  const list = [...ids];
  if (list.length === 0) return [];
  const users = await prisma.user.findMany({ where: { id: { in: list } }, select: USER_NAME_PHOTO_SELECT });
  const people = await Promise.all(users.map(toPerson));
  return people.sort((a, b) => a.name.localeCompare(b.name));
}
