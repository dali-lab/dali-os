import type { VisibilityRule } from "../types";
import { galleryViewerRoles } from "./gallery.server";

export const MISC_VISIBILITY = {
  "misc-lab": async (_event, viewer, request) => (await galleryViewerRoles(viewer.userId, request)).lab,
} as const satisfies Record<string, VisibilityRule>;
