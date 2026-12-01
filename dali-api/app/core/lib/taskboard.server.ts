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
  const tasks = await loadBoardTaskCards(project.id, userId);

  const options: TaskBoardOptions = {
    members: members.map((m) => ({ id: m.userId, name: m.name, photoUrl: null, domainId: null })),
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
