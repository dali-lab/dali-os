import { z } from "zod";
import type { EventDef } from "../types";

export const ROOMS_EVENTS = {
  "room.created": {
    label: "Room created",
    area: "rooms",
    entity: "Room",
    data: z.object({ archived: z.boolean().nullable() }),
    visibility: "rooms-lab",
    audit: { action: "room.create" },
  },
  "room.updated": {
    label: "Room updated",
    area: "rooms",
    entity: "Room",
    data: z.object({ archived: z.boolean().nullable() }),
    visibility: "rooms-lab",
    audit: { action: "room.update" },
  },
  "room_booking.created": {
    label: "Room booked",
    area: "rooms",
    entity: "RoomBooking",
    data: z.object({ roomId: z.string(), source: z.string(), recurring: z.boolean() }),
    visibility: "rooms-booking",
    audit: false,
  },
  "room_booking.updated": {
    label: "Room booking changed",
    area: "rooms",
    entity: "RoomBooking",
    data: z.object({ roomId: z.string(), change: z.enum(["edited", "extended", "retimed"]) }),
    visibility: "rooms-booking",
    audit: false,
  },
  "room_booking.cancelled": {
    label: "Room booking cancelled",
    area: "rooms",
    entity: "RoomBooking",
    data: z.object({ roomId: z.string(), scope: z.enum(["all", "this", "following"]) }),
    visibility: "rooms-booking",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
