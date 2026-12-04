import { isCore } from "~/lib/roles";
import { canEditProject } from "~/lib/project-access.server";
import { canReadBoardProject, canReadBoardTask } from "~/projects/lib/board-access.server";
import type { VisibilityRule } from "../types";

export const PROJECTS_VISIBILITY = {
  task: (event, viewer, request) => canReadBoardTask(viewer.userId, event.entityId, request),
  "project-board-by-data": (event, viewer, request) =>
    canReadBoardProject(viewer.userId, (event.data as { projectId: string }).projectId, request),
  "project-board": (event, viewer, request) => canReadBoardProject(viewer.userId, event.entityId, request),
  "project-edit": (event, viewer, request) => canEditProject(viewer.userId, event.entityId, request),
  "project-core": (_event, viewer, request) => isCore(viewer.userId, request),
  "project-template": async () => true,
} as const satisfies Record<string, VisibilityRule>;
