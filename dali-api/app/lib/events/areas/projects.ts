import { z } from "zod";
import type { EventDef } from "../types";

export const PROJECTS_EVENTS = {
  "task.status.changed": {
    label: "Task status changed",
    area: "projects",
    entity: "Task",
    data: z.object({ from: z.string(), to: z.string(), projectId: z.string() }),
    visibility: "task",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
