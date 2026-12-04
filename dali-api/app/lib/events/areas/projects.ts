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
  "task.created": {
    label: "Task created",
    area: "projects",
    entity: "Task",
    data: z.object({ projectId: z.string(), status: z.string() }),
    visibility: "task",
    audit: false,
  },
  "task.updated": {
    label: "Task updated",
    area: "projects",
    entity: "Task",
    data: z.object({ projectId: z.string(), fields: z.array(z.string()) }),
    visibility: "task",
    audit: false,
  },
  "task.assignees.changed": {
    label: "Task assignees changed",
    area: "projects",
    entity: "Task",
    data: z.object({ projectId: z.string(), added: z.array(z.string()), removed: z.array(z.string()) }),
    visibility: "task",
    audit: false,
  },
  "task.deleted": {
    label: "Task deleted",
    area: "projects",
    entity: "Task",
    data: z.object({ projectId: z.string() }),
    visibility: "project-board-by-data",
    audit: { action: "task.delete" },
  },
  "task.archived": {
    label: "Task archived",
    area: "projects",
    entity: "Task",
    data: z.object({ projectId: z.string() }),
    visibility: "task",
    audit: false,
  },
  "task.comment.created": {
    label: "Task comment added",
    area: "projects",
    entity: "Task",
    data: z.object({ projectId: z.string(), commentId: z.string() }),
    visibility: "task",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
