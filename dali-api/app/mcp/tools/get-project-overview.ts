import { externalImageUrl } from "~/projects/lib/project-cover.server";
import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { fullName } from "~/lib/display";
import { currentSprintBand } from "~/projects/lib/task-board";
import { DAY } from "~/projects/lib/timeline-days";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { resolveTermCodes, type ResolvedTerm } from "./term-codes";

type Input = { projectId: string; terms?: string[]; allTerms?: boolean };

const CURRENT_EPIC_STATUSES = new Set(["Todo", "InProgress", "InReview"]);

async function loadCurrentEpic(projectId: string) {
  const [epics, rollups] = await Promise.all([
    prisma.epic.findMany({
      where: { projectId },
      orderBy: { position: "asc" },
      select: { id: true, title: true, description: true },
    }),
    loadProjectRollups(projectId),
  ]);
  for (const e of epics) {
    const status = rollups.epics.get(e.id)?.effective;
    if (status && CURRENT_EPIC_STATUSES.has(status)) return { ...e, status };
  }
  return null;
}

export class ProjectNotFoundError extends Error {
  status = 404;
  constructor(id: string) {
    super(`Project ${id} not found`);
    this.name = "ProjectNotFoundError";
  }
}

type RosterRow = {
  level: string;
  user: { id: string; firstName: string | null; lastName: string | null };
  domain: { displayName: string };
};

export function rosterEntry(a: RosterRow) {
  return { userId: a.user.id, name: fullName(a.user), domain: a.domain.displayName, level: a.level };
}

export async function runGetProjectOverview(input: Input) {
  const term = await currentTerm();
  const termId = term?.id ?? null;

  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: {
      id: true,
      name: true,
      description: true,
      status: true,
      imageUrl: true,
      repoUrls: true,
      figmaUrls: true,
      paperUrls: true,
      magicPatternsUrls: true,
      overviewPageId: true,
      prdPageId: true,
      projectTerms: {
        select: {
          term: {
            select: { code: true, sortKey: true, startDate: true, endDate: true },
          },
        },
      },
      partners: {
        select: { partnerOrg: { select: { id: true, name: true } } },
      },
    },
  });
  if (!project) throw new ProjectNotFoundError(input.projectId);

  const requestedTerms: ResolvedTerm[] = input.terms?.length ? await resolveTermCodes(input.terms) : [];
  const wantsRosters = input.allTerms || requestedTerms.length > 0;
  const [currentAssignments, openEpic, taskCounts, pastAssignments] = await Promise.all([
    termId
      ? prisma.projectAssignment.findMany({
          where: { projectId: input.projectId, termId },
          select: {
            level: true,
            user: { select: { id: true, firstName: true, lastName: true } },
            domain: { select: { id: true, displayName: true } },
          },
        })
      : Promise.resolve([]),
    loadCurrentEpic(input.projectId),
    prisma.task.groupBy({
      by: ["status"],
      where: { projectId: input.projectId },
      _count: { _all: true },
    }),
    wantsRosters
      ? prisma.projectAssignment.findMany({
          where: {
            projectId: input.projectId,
            ...(input.allTerms ? {} : { termId: { in: requestedTerms.map((t) => t.id) } }),
          },
          orderBy: [
            { level: "asc" },
            { user: { lastName: "asc" } },
            { user: { firstName: "asc" } },
            { userId: "asc" },
          ],
          select: {
            level: true,
            term: { select: { code: true, sortKey: true } },
            user: { select: { id: true, firstName: true, lastName: true } },
            domain: { select: { id: true, displayName: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  const taskCountByStatus: Record<string, number> = {
    Todo: 0,
    InProgress: 0,
    InReview: 0,
    Done: 0,
    Cancelled: 0,
  };
  for (const row of taskCounts) taskCountByStatus[row.status] = row._count._all;

  const sortedTerms = project.projectTerms
    .map((pt) => pt.term)
    .sort((a, b) => a.sortKey - b.sortKey);
  const termCodes = sortedTerms.map((t) => t.code);

  // Current sprint: the term-anchored 7-day band containing today (Sprint 1..N
  // per term), the same grid the board and timeline draw. Null on a break week.
  const termSpans = sortedTerms.map((t) => ({
    code: t.code,
    startsAt: t.startDate.toISOString(),
    endsAt: t.endDate.toISOString(),
  }));
  const band = currentSprintBand(termSpans, new Date());
  const activeSprint = band
    ? {
        label: band.label,
        startsAt: new Date(band.key).toISOString(),
        endsAt: new Date(band.end + DAY).toISOString(),
      }
    : null;

  return {
    id: project.id,
    name: project.name,
    description: project.description,
    status: project.status,
    imageUrl: externalImageUrl(project.imageUrl),
    repoUrls: project.repoUrls,
    figmaUrls: project.figmaUrls,
    paperUrls: project.paperUrls,
    magicPatternsUrls: project.magicPatternsUrls,
    overviewPageId: project.overviewPageId,
    prdPageId: project.prdPageId,
    termCodes,
    partners: project.partners.map((p) => ({
      id: p.partnerOrg.id,
      name: p.partnerOrg.name,
    })),
    currentTermRoster: currentAssignments.map(rosterEntry),
    ...(wantsRosters
      ? {
          rostersByTerm: Object.fromEntries(
            (input.allTerms ? [...sortedTerms, ...pastAssignments.map((a) => a.term)] : requestedTerms)
              .sort((a, b) => a.sortKey - b.sortKey)
              .map((t) => t.code)
              .filter((code, i, codes) => codes.indexOf(code) === i)
              .map((code) => [code, pastAssignments.filter((a) => a.term.code === code).map(rosterEntry)]),
          ),
        }
      : {}),
    activeSprint,
    currentEpic: openEpic
      ? {
          id: openEpic.id,
          title: openEpic.title,
          description: openEpic.description,
          status: openEpic.status,
        }
      : null,
    taskCountByStatus,
  };
}
