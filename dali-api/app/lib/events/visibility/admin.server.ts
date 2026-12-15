import { getUserRoles } from "~/lib/roles";
import type { VisibilityRule } from "../types";

export const ADMIN_VISIBILITY = {
  "admin-feature-flags": async (_event, viewer, request) => {
    const roles = await getUserRoles(viewer.userId, request);
    return roles.isCore || roles.isAdmin;
  },
} as const satisfies Record<string, VisibilityRule>;
