import { z } from "zod";
import type { EventDef } from "../types";

export const COMMENTS_EVENTS = {
  "comment.created": {
    label: "Comment added",
    area: "comments",
    entity: "DocComment",
    data: z.object({
      targetType: z.enum(["doc", "file", "pagedoc"]),
      targetId: z.string(),
      parentId: z.string().nullable(),
    }),
    visibility: "comment-target",
    audit: false,
  },
  "comment.updated": {
    label: "Comment edited",
    area: "comments",
    entity: "DocComment",
    data: z.object({ targetType: z.enum(["doc", "file", "pagedoc"]), targetId: z.string() }),
    visibility: "comment-target",
    audit: false,
  },
  "comment.deleted": {
    label: "Comment deleted",
    area: "comments",
    entity: "DocComment",
    data: z.object({ targetType: z.enum(["doc", "file", "pagedoc"]), targetId: z.string() }),
    visibility: "owner-only",
    audit: { action: "comment.delete" },
  },
} as const satisfies Record<string, EventDef>;
