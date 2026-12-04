import { canReadBoardProject, canReadBoardTask } from "~/projects/lib/board-access.server";
import type { VisibilityRule } from "../types";

export const PROJECTS_VISIBILITY = {
  task: (event, viewer, request) => canReadBoardTask(viewer.userId, event.entityId, request),
  "project-board-by-data": (event, viewer, request) =>
    canReadBoardProject(viewer.userId, (event.data as { projectId: string }).projectId, request),
} as const satisfies Record<string, VisibilityRule>;
