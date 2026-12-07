import { prisma } from "~/lib/db.server";
import { getUserRoles } from "~/lib/roles";
import type { VisibilityRule } from "../types";
import { galleryViewerRoles } from "./gallery.server";

const HIRING_SOURCES = new Set(["Interview", "InterviewHold"]);

export const ROOMS_VISIBILITY = {
  "rooms-lab": async (_event, viewer, request) => (await galleryViewerRoles(viewer.userId, request)).lab,
  "rooms-booking": async (event, viewer, request) => {
    const roles = await getUserRoles(viewer.userId, request);
    if (roles.isCore) return true;
    if (!roles.isLabMemberOrAlum) return false;
    const booking = await prisma.roomBooking.findUnique({
      where: { id: event.entityId },
      select: { source: true, userId: true },
    });
    if (!booking) return false;
    return !HIRING_SOURCES.has(booking.source) || booking.userId === viewer.userId;
  },
} as const satisfies Record<string, VisibilityRule>;
