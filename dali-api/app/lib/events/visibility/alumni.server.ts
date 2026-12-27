import { isCore } from "~/lib/roles";
import type { VisibilityRule } from "../types";

export const ALUMNI_VISIBILITY = {
  "alumni-core-or-subject": async (event, viewer, request) =>
    event.entityId === viewer.userId || (await isCore(viewer.userId, request)),
} as const satisfies Record<string, VisibilityRule>;
