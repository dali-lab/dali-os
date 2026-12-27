import type { ApplicationReview, Prisma } from "~/generated/prisma/client";
import { afterCommit, emit, emitMany, MAX_EMIT_MANY, memberActor, withEvents } from "~/lib/events/emit.server";
import { publishDelibsChange } from "~/hiring/lib/delibs-events.server";
import { describeReviewChange } from "~/hiring/lib/review";
import { isRecordNotFound } from "~/lib/prisma-errors";

type ReviewSource = "manual" | "auto" | "opened";

export async function createReviews(args: {
  cycleId: string;
  actorId: string;
  source: ReviewSource;
  rows: Array<{ domainApplicationId: string; cycleReviewerId: string }>;
  request?: Request;
}): Promise<ApplicationReview[]> {
  return withEvents(async (tx) => {
    const created: ApplicationReview[] = [];
    for (const data of args.rows) {
      created.push(await tx.applicationReview.create({ data }));
    }
    for (let i = 0; i < created.length; i += MAX_EMIT_MANY) {
      await emitMany(
        tx,
        created.slice(i, i + MAX_EMIT_MANY).map((review, j) => ({
          type: "hiring.review.assigned" as const,
          entityId: review.id,
          actor: memberActor(args.actorId),
          data: {
            cycleId: args.cycleId,
            domainApplicationId: args.rows[i + j]!.domainApplicationId,
            cycleReviewerId: args.rows[i + j]!.cycleReviewerId,
            source: args.source,
          },
          request: args.request,
        })),
      );
    }
    return created;
  });
}

export async function openReview(args: {
  cycleId: string;
  actorId: string;
  domainApplicationId: string;
  cycleReviewerId: string;
  request?: Request;
}): Promise<ApplicationReview> {
  return withEvents(async (tx) => {
    const where = {
      cycleReviewerId_domainApplicationId: {
        cycleReviewerId: args.cycleReviewerId,
        domainApplicationId: args.domainApplicationId,
      },
    };
    const existing = await tx.applicationReview.findUnique({ where });
    if (existing) return existing;
    const review = await tx.applicationReview.create({
      data: { cycleReviewerId: args.cycleReviewerId, domainApplicationId: args.domainApplicationId },
    });
    await emit(tx, {
      type: "hiring.review.assigned",
      entityId: review.id,
      actor: memberActor(args.actorId),
      data: {
        cycleId: args.cycleId,
        domainApplicationId: args.domainApplicationId,
        cycleReviewerId: args.cycleReviewerId,
        source: "opened",
      },
      request: args.request,
    });
    return review;
  });
}

type ReviewBefore = Pick<
  ApplicationReview,
  "id" | "domainApplicationId" | "scores" | "feedback" | "rejectionRationale" | "overallRecommendation" | "annotations"
>;

export async function updateReview(args: {
  review: ReviewBefore;
  cycleId: string;
  reviewerUserId: string;
  data: Prisma.ApplicationReviewUncheckedUpdateInput;
  changed: Parameters<typeof describeReviewChange>[1];
  actorId: string;
  request?: Request;
}): Promise<ApplicationReview | null> {
  const change = describeReviewChange(args.review, args.changed);
  return withEvents(async (tx) => {
    const updated = await tx.applicationReview.update({
      where: { id: args.review.id, submittedAt: null },
      data: args.data,
    });
    if (change.fields.length > 0) {
      await emit(tx, {
        type: "hiring.review.updated",
        entityId: args.review.id,
        actor: memberActor(args.actorId),
        data: {
          cycleId: args.cycleId,
          domainApplicationId: args.review.domainApplicationId,
          fields: change.fields,
        },
        auditMetadata: {
          reviewerUserId: args.reviewerUserId,
          ...(change.scores ? { scores: change.scores } : {}),
          ...(change.recommendation ? { recommendation: change.recommendation } : {}),
        },
        request: args.request,
      });
    }
    return updated;
  }).catch((err) => {
    if (isRecordNotFound(err)) return null;
    throw err;
  });
}

export async function submitReview(args: {
  review: Pick<ApplicationReview, "id" | "domainApplicationId">;
  cycleId: string;
  reviewerUserId: string;
  actorId: string;
  request?: Request;
}): Promise<ApplicationReview> {
  const updated = await withEvents(async (tx) => {
    const row = await tx.applicationReview.update({
      where: { id: args.review.id },
      data: { submittedAt: new Date(), submittedById: args.actorId },
    });
    await emit(tx, {
      type: "hiring.review.submitted",
      entityId: args.review.id,
      actor: memberActor(args.actorId),
      data: { cycleId: args.cycleId, domainApplicationId: args.review.domainApplicationId },
      auditMetadata: { reviewerUserId: args.reviewerUserId },
      request: args.request,
    });
    return row;
  });
  afterCommit(() => publishDelibsChange(args.cycleId));
  return updated;
}

export async function unsubmitReview(args: {
  review: Pick<ApplicationReview, "id" | "domainApplicationId">;
  cycleId: string;
  reviewerUserId: string;
  actorId: string;
  request?: Request;
}): Promise<ApplicationReview> {
  const updated = await withEvents(async (tx) => {
    const row = await tx.applicationReview.update({
      where: { id: args.review.id },
      data: { submittedAt: null, submittedById: null },
    });
    await emit(tx, {
      type: "hiring.review.unsubmitted",
      entityId: args.review.id,
      actor: memberActor(args.actorId),
      data: { cycleId: args.cycleId, domainApplicationId: args.review.domainApplicationId },
      auditMetadata: { reviewerUserId: args.reviewerUserId },
      request: args.request,
    });
    return row;
  });
  afterCommit(() => publishDelibsChange(args.cycleId));
  return updated;
}

export async function deleteReview(args: {
  review: Pick<ApplicationReview, "id" | "domainApplicationId" | "submittedAt">;
  cycleId: string;
  reviewerUserId: string;
  actorId: string;
  request?: Request;
}): Promise<void> {
  await withEvents(async (tx) => {
    await tx.applicationReview.delete({ where: { id: args.review.id } });
    await emit(tx, {
      type: "hiring.review.deleted",
      entityId: args.review.id,
      actor: memberActor(args.actorId),
      data: {
        cycleId: args.cycleId,
        domainApplicationId: args.review.domainApplicationId,
        reviewerUserId: args.reviewerUserId,
        wasSubmitted: args.review.submittedAt !== null,
      },
      request: args.request,
    });
  });
}
