import { prisma } from "~/lib/db.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { activeDomainOptions } from "~/lib/reference-cache.server";
import { listActiveCoreMembers } from "~/lib/core-members.server";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";
import { loadBoardTaskCards } from "~/projects/lib/board-task-cards.server";
import type { TaskBoardOptions } from "~/projects/lib/task-board";

export async function loadCoreTaskboard(userId: string, request: Request) {
  const [project, members, domains] = await Promise.all([
    getCoreBoardProject(),
    listActiveCoreMembers(request),
    activeDomainOptions(),
  ]);
  const [tasks, photoRows] = await Promise.all([
    loadBoardTaskCards(project.id, userId),
    prisma.user.findMany({ where: { id: { in: members.map((m) => m.userId) } }, select: { id: true, photoUrl: true } }),
  ]);
  const photos = new Map(await Promise.all(photoRows.map(async (u) => [u.id, await resolvePhotoUrl(u.photoUrl)] as const)));

  const boardMembers = members.map((m) => ({
    id: m.userId,
    name: m.name,
    photoUrl: photos.get(m.userId) ?? null,
    domainId: null,
  }));
  const options: TaskBoardOptions = {
    members: boardMembers,
    owners: boardMembers.map((m) => ({ id: m.id, name: m.name, image: m.photoUrl })),
    domains: domains.map((d) => ({ id: d.id, name: d.displayName })),
    repoUrls: [],
    termSpans: [],
    epics: [],
    stories: [],
    projectFiles: [],
    terms: [],
    currentTermId: null,
  };

  return { projectId: project.id, tasks, options };
}
