import { getCoreBoardProject } from "~/projects/lib/core-board.server";
import { loadBoardTaskCards } from "~/projects/lib/board-task-cards.server";
import { resolveProjectTeam, teamPeople } from "~/projects/lib/project-team.server";
import type { TaskBoardOptions } from "~/projects/lib/task-board";

export async function loadCoreTaskboard(userId: string, request: Request) {
  const project = await getCoreBoardProject();
  const [team, tasks] = await Promise.all([
    resolveProjectTeam(project.id, { request }),
    loadBoardTaskCards(project.id, userId),
  ]);
  const owners = await teamPeople(team.memberIds);

  const options: TaskBoardOptions = {
    members: owners.map((o) => ({ id: o.id, name: o.name, photoUrl: o.image, domainId: null })),
    owners,
    domains: [],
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
