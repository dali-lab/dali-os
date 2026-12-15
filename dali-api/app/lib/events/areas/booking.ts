import { z } from "zod";
import type { EventDef } from "../types";

export const BOOKING_EVENTS = {
  "booking_link.created": {
    label: "Booking link created",
    area: "booking",
    entity: "BookingLink",
    data: z.object({ duplicated: z.boolean() }),
    visibility: "booking-link-owner",
    audit: false,
  },
  "booking_link.updated": {
    label: "Booking link updated",
    area: "booking",
    entity: "BookingLink",
    data: z.object({ change: z.enum(["edited", "paused", "resumed"]) }),
    visibility: "booking-link-owner",
    audit: false,
  },
  "booking_link.deleted": {
    label: "Booking link deleted",
    area: "booking",
    entity: "BookingLink",
    data: z.object({ cancelledBookings: z.number().int() }),
    visibility: "booking-link-owner",
    audit: false,
  },
  "booking.confirmed": {
    label: "Booking confirmed",
    area: "booking",
    entity: "Booking",
    data: z.object({ linkId: z.string() }),
    visibility: "booking-owner",
    audit: false,
  },
  "booking.rescheduled": {
    label: "Booking rescheduled",
    area: "booking",
    entity: "Booking",
    data: z.object({ linkId: z.string(), previousStart: z.string(), start: z.string() }),
    visibility: "booking-owner",
    audit: false,
  },
  "booking.cancelled": {
    label: "Booking cancelled",
    area: "booking",
    entity: "Booking",
    data: z.object({ linkId: z.string(), by: z.enum(["Guest", "Host", "System"]) }),
    visibility: "booking-owner",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
