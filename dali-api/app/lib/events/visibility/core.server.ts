import { isCore } from "~/lib/roles";
import type { VisibilityRule } from "../types";

export const CORE_VISIBILITY = {
  "core-staff": (_event, viewer, request) => isCore(viewer.userId, request),
} as const satisfies Record<string, VisibilityRule>;
