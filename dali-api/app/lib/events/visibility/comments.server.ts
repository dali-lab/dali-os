import { prisma } from "~/lib/db.server";
import { canReadCommentTarget } from "~/lib/doc-comments.server";
import { liveComment } from "~/lib/comment-target";
import type { VisibilityRule } from "../types";

export const COMMENTS_VISIBILITY = {
  "comment-target": async (event, viewer, request) => {
    const comment = liveComment(
      await prisma.docComment.findUnique({
        where: { id: event.entityId },
        select: { targetType: true, targetId: true },
      }),
    );
    return !!comment && canReadCommentTarget(viewer.userId, comment.targetType, comment.targetId, request);
  },
} as const satisfies Record<string, VisibilityRule>;
