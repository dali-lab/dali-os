import { prisma } from "~/lib/db.server";
import { getListservConfig, isListservLead } from "~/core/lib/listserv.server";
import { isAdmin, isCore } from "~/lib/roles";
import type { VisibilityRule } from "../types";

export const CORE_VISIBILITY = {
  "core-staff": (_event, viewer, request) => isCore(viewer.userId, request),
  "core-listserv-submission": async (event, viewer, request) => {
    if (event.actorId === viewer.userId) return true;
    if (!(await isCore(viewer.userId, request))) return false;
    const [row, config, admin] = await Promise.all([
      prisma.listservSubmission.findUnique({ where: { id: event.entityId }, select: { submittedById: true } }),
      getListservConfig(),
      isAdmin(viewer.userId),
    ]);
    return row?.submittedById === viewer.userId || isListservLead(viewer.userId, config, admin);
  },
} as const satisfies Record<string, VisibilityRule>;
