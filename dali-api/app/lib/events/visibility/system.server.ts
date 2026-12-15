import type { VisibilityRule } from "../types";

export const SYSTEM_VISIBILITY = {
  "owner-only": async (event, viewer) => event.actorId !== null && event.actorId === viewer.userId,
} as const satisfies Record<string, VisibilityRule>;
