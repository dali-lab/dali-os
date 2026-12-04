import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { MAX_EMIT_MANY, SYSTEM, emit, emitMany, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type PostKind = "Job" | "ChatAsk" | "DaliUpdate";
const actorOf = (userId: string | null) => (userId ? memberActor(userId) : SYSTEM);

export async function createOpportunityPost(
  data: Prisma.OpportunityPostUncheckedCreateInput,
  tx?: EventTx,
): Promise<{ id: string }> {
  return withEventsTx(tx, async (db) => {
    const post = await db.opportunityPost.create({ data, select: { id: true } });
    await emit(db, {
      type: "opportunity.post.created",
      entityId: post.id,
      actor: actorOf(data.authorId ?? null),
      data: { kind: data.kind as PostKind },
    });
    return post;
  });
}

export async function deleteOpportunityPost(args: { postId: string; viewerId: string; core: boolean }, tx?: EventTx) {
  await withEventsTx(tx, async (db) => {
    const { count } = await db.opportunityPost.deleteMany({
      where: { id: args.postId, ...(args.core ? {} : { authorId: args.viewerId }) },
    });
    if (count === 0) return;
    await emit(db, {
      type: "opportunity.post.deleted",
      entityId: args.postId,
      actor: memberActor(args.viewerId),
      data: {},
    });
  });
}

export async function closeOpportunityPost(args: { postId: string; viewerId: string }, tx?: EventTx) {
  await withEventsTx(tx, async (db) => {
    const { count } = await db.opportunityPost.updateMany({
      where: { id: args.postId, authorId: args.viewerId, closedAt: null, kind: { in: ["Job", "ChatAsk"] } },
      data: { closedAt: new Date() },
    });
    if (count === 0) return;
    await emit(db, {
      type: "opportunity.post.closed",
      entityId: args.postId,
      actor: memberActor(args.viewerId),
      data: { reason: "author" },
    });
  });
}

export async function reopenOpportunityPost(args: { postId: string; viewerId: string }, tx?: EventTx) {
  await withEventsTx(tx, async (db) => {
    const { count } = await db.opportunityPost.updateMany({
      where: { id: args.postId, authorId: args.viewerId, kind: "Job", stillOpenAskedAt: { not: null } },
      data: { stillOpenAskedAt: null, confirmedOpenAt: new Date() },
    });
    if (count === 0) return;
    await emit(db, {
      type: "opportunity.post.reopened",
      entityId: args.postId,
      actor: memberActor(args.viewerId),
      data: {},
    });
  });
}

export async function closeOpportunityPostsAsSystem(
  args: { where: Prisma.OpportunityPostWhereInput; data: Prisma.OpportunityPostUpdateManyMutationInput; reason: "unanswered" | "dead_link" | "expired" },
  tx?: EventTx,
): Promise<number> {
  return withEventsTx(tx, async (db) => {
    const rows = await db.opportunityPost.findMany({ where: args.where, select: { id: true } });
    if (rows.length === 0) return 0;
    const ids = rows.map((r) => r.id);
    const { count } = await db.opportunityPost.updateMany({
      where: { id: { in: ids }, closedAt: null },
      data: args.data,
    });
    for (let i = 0; i < ids.length; i += MAX_EMIT_MANY) {
      await emitMany(
        db,
        ids.slice(i, i + MAX_EMIT_MANY).map((id) => ({
          type: "opportunity.post.closed" as const,
          entityId: id,
          actor: SYSTEM,
          data: { reason: args.reason },
        })),
      );
    }
    return count;
  });
}

export async function createOpportunityComment(
  args: { postId: string; authorId: string; body: string },
  tx?: EventTx,
) {
  return withEventsTx(tx, async (db) => {
    const comment = await db.opportunityComment.create({
      data: { postId: args.postId, authorId: args.authorId, body: args.body },
      select: { id: true },
    });
    await emit(db, {
      type: "opportunity.comment.created",
      entityId: comment.id,
      actor: memberActor(args.authorId),
      data: { postId: args.postId },
    });
    return comment;
  });
}

export async function deleteOpportunityComment(
  args: { commentId: string; viewerId: string; core: boolean },
  tx?: EventTx,
) {
  const own = args.core ? {} : { authorId: args.viewerId };
  const existing = await prisma.opportunityComment.findFirst({
    where: { id: args.commentId, ...own },
    select: { postId: true },
  });
  if (!existing) return;
  await withEventsTx(tx, async (db) => {
    const { count } = await db.opportunityComment.deleteMany({ where: { id: args.commentId, ...own } });
    if (count === 0) return;
    await emit(db, {
      type: "opportunity.comment.deleted",
      entityId: args.commentId,
      actor: memberActor(args.viewerId),
      data: { postId: existing.postId },
    });
  });
}

export async function createOpportunityResponse(
  args: { postId: string; userId: string; kind: "Interested" | "ChatOffer"; note: string | null },
  tx?: EventTx,
) {
  return withEventsTx(tx, async (db) => {
    const response = await db.opportunityResponse.create({
      data: { postId: args.postId, userId: args.userId, kind: args.kind, note: args.note },
      select: { id: true },
    });
    await emit(db, {
      type: "opportunity.response.created",
      entityId: response.id,
      actor: memberActor(args.userId),
      data: { postId: args.postId, kind: args.kind },
    });
    return response;
  });
}
