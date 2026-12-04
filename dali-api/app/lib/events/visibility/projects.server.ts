import { isCore, isProjectMember } from "~/lib/roles";
import { canEditProject } from "~/lib/project-access.server";
import { canReadBoardProject, canReadBoardTask } from "~/projects/lib/board-access.server";
import type { VisibilityRule } from "../types";
import { keyedBy } from "../visibility-keys";

export const PROJECTS_VISIBILITY = {
  task: (event, viewer, request) => canReadBoardTask(viewer.userId, event.entityId, request),
  "project-board-by-data": keyedBy(["projectId"], (event, viewer, request) =>
    canReadBoardProject(viewer.userId, (event.data as { projectId: string }).projectId, request),
  ),
  "project-board": (event, viewer, request) => canReadBoardProject(viewer.userId, event.entityId, request),
  "project-edit": (event, viewer, request) => canEditProject(viewer.userId, event.entityId, request),
  "project-core": (_event, viewer, request) => isCore(viewer.userId, request),
  "project-template": async () => true,
  "project-roster": keyedBy(["projectId", "userId"], async (event, viewer, request) => {
    const { projectId, userId } = event.data as { projectId: string; userId: string };
    if (viewer.userId === userId) return true;
    return (await isCore(viewer.userId, request)) || (await isProjectMember(viewer.userId, projectId, request));
  }),
} as const satisfies Record<string, VisibilityRule>;
