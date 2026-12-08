import { z } from "zod";
import type { EventDef } from "../types";

const none = z.object({});

export const BLOG_EVENTS = {
  "blog_post.created": {
    label: "Story draft created",
    area: "blog",
    entity: "BlogPost",
    data: none,
    visibility: "blog-post-staff",
    audit: false,
  },
  "blog_post.updated": {
    label: "Story updated",
    area: "blog",
    entity: "BlogPost",
    data: z.object({ fields: z.array(z.string()) }),
    visibility: "blog-post-view",
    audit: false,
  },
  "blog_post.visibility_changed": {
    label: "Story audience changed",
    area: "blog",
    entity: "BlogPost",
    data: z.object({ visibility: z.enum(["Internal", "Public"]) }),
    visibility: "blog-post-view",
    audit: { action: "blog.visibility.change" },
  },
  "blog_post.submitted": {
    label: "Story submitted for review",
    area: "blog",
    entity: "BlogPost",
    data: none,
    visibility: "blog-post-staff",
    audit: false,
  },
  "blog_post.published": {
    label: "Story published",
    area: "blog",
    entity: "BlogPost",
    data: z.object({ visibility: z.enum(["Internal", "Public"]) }),
    visibility: "blog-post-view",
    audit: false,
  },
  "blog_post.unpublished": {
    label: "Story unpublished",
    area: "blog",
    entity: "BlogPost",
    data: none,
    visibility: "blog-post-staff",
    audit: false,
  },
  "blog_post.pin_changed": {
    label: "Story pin changed",
    area: "blog",
    entity: "BlogPost",
    data: z.object({ pinned: z.boolean() }),
    visibility: "blog-post-view",
    audit: false,
  },
  "blog_post.deleted": {
    label: "Story deleted",
    area: "blog",
    entity: "BlogPost",
    data: none,
    visibility: "owner-only",
    audit: false,
  },
  "blog_comment.created": {
    label: "Story comment added",
    area: "blog",
    entity: "BlogPost",
    data: z.object({ commentId: z.string() }),
    visibility: "blog-post-view",
    audit: false,
  },
  "blog_comment.deleted": {
    label: "Story comment deleted",
    area: "blog",
    entity: "BlogPost",
    data: z.object({ commentId: z.string() }),
    visibility: "blog-post-view",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
