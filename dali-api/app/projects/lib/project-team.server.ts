import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { listActiveCoreMembers } from "~/lib/core-members.server";
import { currentTermInstructorIds } from "~/projects/lib/education-board.server";
import { assignableAssignments } from "~/projects/lib/task-board";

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
    source: usedTermId && usedTermId !== term?.id ? "latest-term" : "term",
  };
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
    case "AlumniOutreach": {
      const members = await listActiveCoreMembers(opts.request);
      return { kind, memberIds: new Set(members.map((m) => m.userId)), source: "core" };
    }
    case "EducationBoard": {
      const [instructors, core] = await Promise.all([
        currentTermInstructorIds(opts.request),
        listActiveCoreMembers(opts.request),
      ]);
      return {
        kind,
        memberIds: new Set([...instructors, ...core.map((m) => m.userId)]),
        source: "education",
      };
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

export class OffTeamAssigneeError extends Error {
  status = 400 as const;
  constructor() {
    super("Assignees must be on the project team.");
    this.name = "OffTeamAssigneeError";
  }
}
