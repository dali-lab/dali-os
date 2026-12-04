import { z } from "zod";
import type { EventDef } from "../types";

const status = z.enum(["Draft", "Published", "Archived"]);

export const ACTIVITIES_EVENTS = {
  "activity.created": {
    label: "Activity created",
    area: "activities",
    entity: "Activity",
    data: z.object({ kind: z.string(), termId: z.string().nullable() }),
    visibility: "activities-core",
    audit: { action: "activities.create" },
  },
  "activity.cloned": {
    label: "Activity cloned",
    area: "activities",
    entity: "Activity",
    data: z.object({ kind: z.string(), clonedFromId: z.string() }),
    visibility: "activities-core",
    audit: { action: "activities.clone" },
  },
  "activity.updated": {
    label: "Activity updated",
    area: "activities",
    entity: "Activity",
    data: z.object({ fields: z.array(z.string()) }),
    visibility: "activities-core",
    audit: { action: "activities.update" },
  },
  "activity.status_changed": {
    label: "Activity status changed",
    area: "activities",
    entity: "Activity",
    data: z.object({ from: status, to: status }),
    visibility: "activities-participant",
    audit: { action: "activities.status" },
  },
  "activity.deleted": {
    label: "Activity deleted",
    area: "activities",
    entity: "Activity",
    data: z.object({ kind: z.string() }),
    visibility: "activities-core",
    audit: { action: "activities.delete" },
  },
  "activity.teams_saved": {
    label: "Activity teams saved",
    area: "activities",
    entity: "Activity",
    data: z.object({ teamCount: z.number().int(), participantCount: z.number().int() }),
    visibility: "activities-participant",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
