import { loadHubAccess } from "~/resources/lib/resources.server";
import type { VisibilityRule } from "../types";

export const RESOURCES_VISIBILITY = {
  "resources-view": async (event, viewer, request) =>
    (await loadHubAccess(viewer.userId, { hubId: event.entityId }, request)) !== null,
  "resources-edit": async (event, viewer, request) =>
    (await loadHubAccess(viewer.userId, { hubId: event.entityId }, request))?.canEdit === true,
} as const satisfies Record<string, VisibilityRule>;
