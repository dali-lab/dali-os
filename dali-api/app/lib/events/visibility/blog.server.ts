import { prisma } from "~/lib/db.server";
import { storiesAccess } from "~/lib/stories.server";
import type { VisibilityRule } from "../types";

async function loadPostViewer(userId: string, postId: string, request: Request) {
  const [access, post] = await Promise.all([
    storiesAccess(userId, request),
    prisma.blogPost.findUnique({ where: { id: postId }, select: { authorId: true, publishedAt: true } }),
  ]);
  return access && post ? { access, post } : null;
}

export const BLOG_VISIBILITY = {
  "blog-post-view": async (event, viewer, request) => {
    const found = await loadPostViewer(viewer.userId, event.entityId, request);
    if (!found) return false;
    return found.post.publishedAt !== null || found.post.authorId === viewer.userId || found.access.core;
  },
  "blog-post-staff": async (event, viewer, request) => {
    const found = await loadPostViewer(viewer.userId, event.entityId, request);
    return !!found && (found.post.authorId === viewer.userId || found.access.core);
  },
} as const satisfies Record<string, VisibilityRule>;
