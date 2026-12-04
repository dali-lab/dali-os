import { isAdmin } from "~/lib/roles";
import type { VisibilityRule } from "../types";

export const PAYROLL_VISIBILITY = {
  "payroll-admin": async (_event, viewer) => isAdmin(viewer.userId),
  "payroll-time-entry-owner": async (event, viewer) =>
    (event.data as { userId?: string } | null)?.userId === viewer.userId,
} as const satisfies Record<string, VisibilityRule>;
