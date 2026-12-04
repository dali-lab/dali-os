import { prisma } from "~/lib/db.server";
import { getUserRoles } from "~/lib/roles";
import type { VisibilityRule } from "../types";

export async function galleryViewerRoles(userId: string, request: Request) {
  const roles = await getUserRoles(userId, request);
  return { lab: roles.isLabMemberOrAlum || roles.isCore, core: roles.isCore };
}

async function postHiddenFrom(postId: string, userId: string) {
  const post = await prisma.galleryPost.findUnique({
    where: { id: postId },
    select: { hiddenAt: true, authorId: true },
  });
  return post !== null && post.hiddenAt !== null && post.authorId !== userId;
}

export const GALLERY_VISIBILITY = {
  "gallery-lab": async (_event, viewer, request) => (await galleryViewerRoles(viewer.userId, request)).lab,
  "gallery-post": async (event, viewer, request) => {
    const roles = await galleryViewerRoles(viewer.userId, request);
    if (!roles.lab) return false;
    return roles.core || !(await postHiddenFrom(event.entityId, viewer.userId));
  },
  "gallery-moderation": async (event, viewer, request) => {
    const roles = await galleryViewerRoles(viewer.userId, request);
    if (roles.core) return true;
    if (!roles.lab) return false;
    const post = await prisma.galleryPost.findUnique({ where: { id: event.entityId }, select: { authorId: true } });
    return post?.authorId === viewer.userId;
  },
} as const satisfies Record<string, VisibilityRule>;
