import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import type { VisibilityRule } from "../types";

export const ACTIVITIES_VISIBILITY = {
  "activities-core": (event, viewer, request) => isCore(viewer.userId, request),
  "activities-participant": async (event, viewer, request) => {
    if (await isCore(viewer.userId, request)) return true;
    const row = await prisma.activityParticipant.findUnique({
      where: { activityId_userId: { activityId: event.entityId, userId: viewer.userId } },
      select: { userId: true },
    });
    return row !== null;
  },
} as const satisfies Record<string, VisibilityRule>;
