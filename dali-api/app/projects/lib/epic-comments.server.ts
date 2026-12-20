import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { STORY_COMMENT_SELECT } from "./story-comments.server";

export {
  STORY_COMMENT_SELECT as EPIC_COMMENT_SELECT,
  shapeStoryComment as shapeEpicComment,
  parseCommentBody,
} from "./story-comments.server";

type CommentCtx = { epicId: string; projectId: string; actorId: string; request?: Request };

export async function createEpicComment(a: CommentCtx & { body: string }, tx?: EventTx) {
  return withEventsTx(tx, async (db) => {
    const row = await db.epicComment.create({
      data: { epicId: a.epicId, authorId: a.actorId, body: a.body },
      select: STORY_COMMENT_SELECT,
    });
    await emit(db, {
      type: "epic.comment.created",
      entityId: a.epicId,
      actor: memberActor(a.actorId),
      data: { projectId: a.projectId, commentId: row.id },
      request: a.request,
    });
    return row;
  });
}

export async function updateEpicComment(a: CommentCtx & { commentId: string; body: string }, tx?: EventTx) {
  return withEventsTx(tx, async (db) => {
    const row = await db.epicComment.update({
      where: { id: a.commentId },
      data: { body: a.body },
      select: STORY_COMMENT_SELECT,
    });
    await emit(db, {
      type: "epic.comment.updated",
      entityId: a.epicId,
      actor: memberActor(a.actorId),
      data: { projectId: a.projectId, commentId: a.commentId },
      request: a.request,
    });
    return row;
  });
}

export async function deleteEpicComment(a: CommentCtx & { commentId: string }, tx?: EventTx) {
  await withEventsTx(tx, async (db) => {
    await db.epicComment.delete({ where: { id: a.commentId } });
    await emit(db, {
      type: "epic.comment.deleted",
      entityId: a.epicId,
      actor: memberActor(a.actorId),
      data: { projectId: a.projectId, commentId: a.commentId },
      request: a.request,
    });
  });
}
