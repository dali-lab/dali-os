import { canReadBoardTask } from "~/projects/lib/board-access.server";
import type { VisibilityRule } from "../types";

export const PROJECTS_VISIBILITY = {
  task: (event, viewer, request) => canReadBoardTask(viewer.userId, event.entityId, request),
} as const satisfies Record<string, VisibilityRule>;
