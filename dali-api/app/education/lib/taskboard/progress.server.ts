import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { USER_NAME_PHOTO_SELECT } from "~/lib/prisma-shapes";
import { resolvePhotoUrl } from "~/lib/photo";
import { currentTerm } from "~/lib/roles";
import { loadBoardTaskCards } from "~/projects/lib/board-task-cards.server";
import { currentTermInstructorIds, getEducationBoardProject } from "~/projects/lib/education-board.server";
import { loadProgressBoardData } from "~/projects/lib/progress-board.server";
import { resolveProjectTeam } from "~/projects/lib/project-team.server";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import type { ProgressTimelineData } from "~/projects/progress/types";
import { toOfferingOption } from "./progress-offerings";
import { loadEducationYearView } from "./year-view.server";

const OFFERING_SELECT = {
  id: true,
  title: true,
  type: true,
  status: true,
  startsAt: true,
  endsAt: true,
  sessions: { orderBy: { datetime: "asc" as const }, select: { datetime: true } },
} as const;

export async function loadEducationProgress(args: { userId: string; request: Request; currentUserName: string }) {
  const { userId, request } = args;
  const [project, term] = await Promise.all([getEducationBoardProject(), currentTerm(request)]);
  const [team, instructorIds, tasks, yearView, offeringRows] = await Promise.all([
    resolveProjectTeam(project.id, { request }),
    currentTermInstructorIds(request),
    loadBoardTaskCards(project.id, userId),
    loadEducationYearView({ request }),
    prisma.educationOffering.findMany({
      where: { status: { not: "Archived" }, OR: [{ endsAt: null }, { endsAt: { gte: new Date() } }] },
      orderBy: [{ startsAt: "asc" }, { title: "asc" }],
      select: OFFERING_SELECT,
    }),
  ]);

  const window = term ? { startDate: term.startDate, endDate: term.endDate } : null;
  const offerings = offeringRows.map((o) => toOfferingOption(o, window));
  const linked = new Set<string>();
  const linkedRows = await prisma.task.findMany({
    where: { projectId: project.id, archivedAt: null, offeringId: { not: null } },
    select: { offeringId: true },
    distinct: ["offeringId"],
  });
  for (const r of linkedRows) if (r.offeringId) linked.add(r.offeringId);
  const missing = [...linked].filter((id) => !offerings.some((o) => o.id === id));
  if (missing.length > 0) {
    const extra = await prisma.educationOffering.findMany({ where: { id: { in: missing } }, select: OFFERING_SELECT });
    offerings.push(...extra.map((o) => ({ ...toOfferingOption(o, window), thisTerm: false })));
  }

  const users = team.memberIds.size
    ? await prisma.user.findMany({ where: { id: { in: [...team.memberIds] } }, select: USER_NAME_PHOTO_SELECT })
    : [];
  const members = (
    await Promise.all(
      users.map(async (u) => ({ id: u.id, name: fullName(u), photoUrl: await resolvePhotoUrl(u.photoUrl), domainId: null })),
    )
  )
    .sort((a, b) => a.name.localeCompare(b.name));

  const options: TaskBoardOptions = {
    members,
    domains: [],
    repoUrls: [],
    termSpans: [],
    epics: [],
    stories: [],
    projectFiles: [],
    terms: [],
    currentTermId: null,
    offerings,
  };

  const data = await loadProgressBoardData({
    projectId: project.id,
    userId,
    request,
    canEditSettings: false,
    memberDirectory: members,
  });
  if (!data) return null;

  const timeline: ProgressTimelineData = {
    epics: [],
    terms: yearView.columns
      .filter((c) => c.kind === "Term")
      .map((c) => ({ code: c.label, startsAt: `${c.startsOn}T00:00:00.000Z`, endsAt: `${c.endsOn}T00:00:00.000Z` })),
    education: {
      academicYear: yearView.academicYear,
      columns: yearView.columns,
      offerings: yearView.offerings,
    },
  };

  return {
    projectId: project.id,
    tasks,
    options,
    progress: {
      ...data,
      educationTerm: term
        ? { code: term.code, startMs: term.startDate.getTime(), endMs: term.endDate.getTime() }
        : null,
    },
    timeline,
    header: {
      termCode: term?.code ?? null,
      instructors: members.filter((m) => instructorIds.has(m.id)).map((m) => ({ id: m.id, name: m.name, photoUrl: m.photoUrl })),
    },
  };
}
