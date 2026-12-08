import { prisma } from "~/lib/db.server";
import type { VisibilityRule } from "../types";

export const BOOKING_VISIBILITY = {
  "booking-link-owner": async (event, viewer) => {
    const link = await prisma.bookingLink.findUnique({ where: { id: event.entityId }, select: { ownerId: true } });
    return link?.ownerId === viewer.userId;
  },
  "booking-owner": async (event, viewer) => {
    const booking = await prisma.booking.findUnique({
      where: { id: event.entityId },
      select: { link: { select: { ownerId: true } } },
    });
    return booking?.link.ownerId === viewer.userId;
  },
} as const satisfies Record<string, VisibilityRule>;
