import { z } from "zod";
import type { EventDef } from "../types";

const cycle = z.object({ cycleId: z.string() });

export const HIRING_EVENTS = {
  "hiring.event.created": {
    label: "Hiring event created",
    area: "hiring",
    entity: "HiringEvent",
    data: cycle.extend({ kind: z.string() }),
    visibility: "hiring-cycle-staff",
    audit: { action: "hiring.event.create" },
  },
  "hiring.event.updated": {
    label: "Hiring event updated",
    area: "hiring",
    entity: "HiringEvent",
    data: cycle,
    visibility: "hiring-cycle-staff",
    audit: { action: "hiring.event.update" },
  },
  "hiring.event.deleted": {
    label: "Hiring event deleted",
    area: "hiring",
    entity: "HiringEvent",
    data: cycle,
    visibility: "hiring-cycle-staff",
    audit: { action: "hiring.event.delete" },
  },
  "hiring.event.check_in_opened": {
    label: "Hiring event check-in opened",
    area: "hiring",
    entity: "HiringEvent",
    data: cycle,
    visibility: "hiring-cycle-staff",
    audit: { action: "hiring.event.checkin.open" },
  },
  "hiring.event.check_in_closed": {
    label: "Hiring event check-in closed",
    area: "hiring",
    entity: "HiringEvent",
    data: cycle,
    visibility: "hiring-cycle-staff",
    audit: { action: "hiring.event.checkin.close" },
  },
  "hiring.event.broadcast_started": {
    label: "Hiring event check-in shown on displays",
    area: "hiring",
    entity: "HiringEvent",
    data: cycle,
    visibility: "hiring-cycle-staff",
    audit: { action: "hiring.event.broadcast.on" },
  },
  "hiring.event.broadcast_stopped": {
    label: "Hiring event check-in removed from displays",
    area: "hiring",
    entity: "HiringEvent",
    data: cycle,
    visibility: "hiring-cycle-staff",
    audit: { action: "hiring.event.broadcast.off" },
  },
  "hiring.event.checked_in": {
    label: "Applicant checked in to a hiring event",
    area: "hiring",
    entity: "HiringEvent",
    data: cycle,
    visibility: "hiring-cycle-staff",
    audit: { action: "hiring.event.checkin.self" },
  },
  "hiring.event.attendance_marked": {
    label: "Hiring event attendance marked",
    area: "hiring",
    entity: "HiringEvent",
    data: cycle.extend({ userId: z.string(), present: z.boolean() }),
    visibility: "hiring-cycle-staff",
    audit: { action: "hiring.event.attendance.mark" },
  },
} as const satisfies Record<string, EventDef>;
