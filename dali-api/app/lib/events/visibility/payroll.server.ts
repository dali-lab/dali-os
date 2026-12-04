import { isAdmin } from "~/lib/roles";
import type { VisibilityRule } from "../types";
import { keyedBy } from "../visibility-keys";

export const PAYROLL_VISIBILITY = {
  "payroll-admin": async (_event, viewer) => isAdmin(viewer.userId),
  "payroll-time-entry-owner": keyedBy(["userId"], async (event, viewer) =>
    (event.data as { userId?: string } | null)?.userId === viewer.userId,
  ),
} as const satisfies Record<string, VisibilityRule>;
