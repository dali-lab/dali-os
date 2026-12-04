import { prisma } from "~/lib/db.server";
import { isAdmin, isCore, isLabMemberOrAlum } from "~/lib/roles";
import type { VisibilityRule } from "../types";

export const MEMBERS_VISIBILITY = {
  "members-core": (_event, viewer, request) => isCore(viewer.userId, request),
  "members-core-or-subject": async (event, viewer, request) =>
    event.entityId === viewer.userId || (await isCore(viewer.userId, request)),
  "members-lab-or-subject": async (event, viewer, request) => {
    if (event.entityId === viewer.userId) return true;
    if (await isLabMemberOrAlum(event.entityId, request)) return isLabMemberOrAlum(viewer.userId, request);
    return isCore(viewer.userId, request);
  },
  "members-group": async (event, viewer) => {
    if (await isAdmin(viewer.userId)) return true;
    const group = await prisma.groupDefinition.findUnique({
      where: { id: event.entityId },
      select: { staticMemberIds: true },
    });
    return !!group?.staticMemberIds.includes(viewer.userId);
  },
} as const satisfies Record<string, VisibilityRule>;
