import { z } from "zod";
import type { EventDef } from "../types";

export const MISC_EVENTS = {
  "feedback_post.created": {
    label: "Feedback posted",
    area: "misc",
    entity: "FeedbackPost",
    data: z.object({}),
    visibility: "misc-lab",
    audit: false,
  },
  "feedback_post.deleted": {
    label: "Feedback deleted",
    area: "misc",
    entity: "FeedbackPost",
    data: z.object({}),
    visibility: "misc-lab",
    audit: false,
  },
  "feedback_comment.created": {
    label: "Feedback comment added",
    area: "misc",
    entity: "FeedbackComment",
    data: z.object({ postId: z.string() }),
    visibility: "misc-lab",
    audit: false,
  },
  "feedback_comment.deleted": {
    label: "Feedback comment deleted",
    area: "misc",
    entity: "FeedbackComment",
    data: z.object({ postId: z.string() }),
    visibility: "misc-lab",
    audit: false,
  },
  "custom_emoji.created": {
    label: "Custom emoji added",
    area: "misc",
    entity: "CustomEmoji",
    data: z.object({ name: z.string() }),
    visibility: "misc-lab",
    audit: { action: "custom_emoji.add" },
  },
  "custom_emoji.deleted": {
    label: "Custom emoji deleted",
    area: "misc",
    entity: "CustomEmoji",
    data: z.object({}),
    visibility: "misc-lab",
    audit: { action: "custom_emoji.delete" },
  },
} as const satisfies Record<string, EventDef>;
