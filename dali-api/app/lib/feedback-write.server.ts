import { emit, memberActor, withEvents } from "~/lib/events/emit.server";

type Author = { userId: string; core: boolean };

export async function createFeedbackPost(
  input: { authorId: string; body: string; screenshotKey: string | null; pagePath: string | null; alumni: boolean },
  request?: Request,
) {
  await withEvents(async (tx) => {
    const post = await tx.feedbackPost.create({ data: input, select: { id: true } });
    await emit(tx, {
      type: "feedback_post.created",
      entityId: post.id,
      actor: memberActor(input.authorId),
      data: {},
      request,
    });
  });
}

export async function deleteFeedbackPost(id: string, viewer: Author, request?: Request) {
  await withEvents(async (tx) => {
    const post = await tx.feedbackPost.findFirst({
      where: { id, ...(viewer.core ? {} : { authorId: viewer.userId }) },
      select: { id: true },
    });
    if (!post) return;
    await tx.feedbackPost.delete({ where: { id: post.id } });
    await emit(tx, {
      type: "feedback_post.deleted",
      entityId: post.id,
      actor: memberActor(viewer.userId),
      data: {},
      request,
    });
  });
}

export async function createFeedbackComment(
  input: { postId: string; authorId: string; body: string },
  request?: Request,
) {
  await withEvents(async (tx) => {
    const comment = await tx.feedbackComment.create({ data: input, select: { id: true } });
    await emit(tx, {
      type: "feedback_comment.created",
      entityId: comment.id,
      actor: memberActor(input.authorId),
      data: { postId: input.postId },
      request,
    });
  });
}

export async function deleteFeedbackComment(id: string, viewer: Author, request?: Request) {
  await withEvents(async (tx) => {
    const comment = await tx.feedbackComment.findFirst({
      where: { id, ...(viewer.core ? {} : { authorId: viewer.userId }) },
      select: { id: true, postId: true },
    });
    if (!comment) return;
    await tx.feedbackComment.delete({ where: { id: comment.id } });
    await emit(tx, {
      type: "feedback_comment.deleted",
      entityId: comment.id,
      actor: memberActor(viewer.userId),
      data: { postId: comment.postId },
      request,
    });
  });
}
