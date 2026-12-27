import type { Prisma } from "~/generated/prisma/client";
import { emit, emitMany, MAX_EMIT_MANY, memberActor, SYSTEM, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { HIRING_STAFF_USER_SELECT } from "~/hiring/lib/user-shapes";

export type RosterSource = "manual" | "mentors" | "pool" | "defaults" | "setup" | "applicants-changed";

const actorFor = (actorId?: string) => (actorId ? memberActor(actorId) : SYSTEM);

export async function addReviewers(
  args: {
    cycleId: string;
    rows: Array<{ userId: string; domainId: string }>;
    source: RosterSource;
    actorId?: string;
    skipDuplicates?: boolean;
    request?: Request;
  },
  tx?: EventTx,
) {
  if (args.rows.length === 0) return [];
  return withEventsTx(tx, async (db) => {
    const created = await db.cycleReviewer.createManyAndReturn({
      data: args.rows.map((r) => ({ ...r, applicationCycleId: args.cycleId })),
      skipDuplicates: args.skipDuplicates ?? true,
    });
    for (let i = 0; i < created.length; i += MAX_EMIT_MANY) {
      await emitMany(
        db,
        created.slice(i, i + MAX_EMIT_MANY).map((row) => ({
      type: "hiring.cycle.reviewer.added" as const,
      entityId: row.id,
      actor: actorFor(args.actorId),
      data: { cycleId: args.cycleId, userId: row.userId, domainId: row.domainId, source: args.source },
      request: args.request,
    })),
      );
    }
    return created;
  });
}

export async function updateReviewerDomain(args: {
  cycleId: string;
  reviewerId: string;
  domainId?: string;
  actorId: string;
  request?: Request;
}) {
  return withEventsTx(undefined, async (tx) => {
    const reviewer = await tx.cycleReviewer.update({
      where: { id: args.reviewerId },
      data: { domainId: args.domainId },
      include: { user: { select: HIRING_STAFF_USER_SELECT }, domain: true },
    });
    await emit(tx, {
      type: "hiring.cycle.reviewer.updated",
      entityId: reviewer.id,
      actor: memberActor(args.actorId),
      data: { cycleId: args.cycleId, userId: reviewer.userId, domainId: reviewer.domainId },
      request: args.request,
    });
    return reviewer;
  });
}

export async function removeReviewers(
  args: {
    cycleId: string;
    where: Prisma.CycleReviewerWhereInput;
    source: RosterSource;
    actorId?: string;
    deleteReviews?: boolean;
    request?: Request;
  },
  tx?: EventTx,
) {
  return withEventsTx(tx, async (db) => {
    const rows = await db.cycleReviewer.findMany({
      where: { ...args.where, applicationCycleId: args.cycleId },
      select: { id: true, userId: true, domainId: true },
    });
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const reviewCounts = new Map<string, number>();
    if (args.deleteReviews) {
      const reviews = await db.applicationReview.findMany({
        where: { cycleReviewerId: { in: ids } },
        select: { cycleReviewerId: true },
      });
      for (const r of reviews) reviewCounts.set(r.cycleReviewerId, (reviewCounts.get(r.cycleReviewerId) ?? 0) + 1);
      await db.applicationReview.deleteMany({ where: { cycleReviewerId: { in: ids } } });
    }
    await db.cycleReviewer.deleteMany({ where: { id: { in: ids } } });
    for (let i = 0; i < rows.length; i += MAX_EMIT_MANY) {
      await emitMany(
        db,
        rows.slice(i, i + MAX_EMIT_MANY).map((row) => ({
      type: "hiring.cycle.reviewer.removed" as const,
      entityId: row.id,
      actor: actorFor(args.actorId),
      data: {
        cycleId: args.cycleId,
        userId: row.userId,
        domainId: row.domainId,
        deletedReviews: reviewCounts.get(row.id) ?? 0,
        source: args.source,
      },
      request: args.request,
    })),
      );
    }
    return rows;
  });
}

export async function addInterviewers(
  args: {
    cycleId: string;
    rows: Array<{ userId: string; domainId: string; interviewRoundId: string }>;
    source: RosterSource;
    actorId?: string;
    skipDuplicates?: boolean;
    request?: Request;
  },
  tx?: EventTx,
) {
  if (args.rows.length === 0) return [];
  return withEventsTx(tx, async (db) => {
    const created = await db.cycleInterviewer.createManyAndReturn({
      data: args.rows.map((r) => ({ ...r, applicationCycleId: args.cycleId })),
      skipDuplicates: args.skipDuplicates ?? true,
    });
    for (let i = 0; i < created.length; i += MAX_EMIT_MANY) {
      await emitMany(
        db,
        created.slice(i, i + MAX_EMIT_MANY).map((row) => ({
      type: "hiring.cycle.interviewer.added" as const,
      entityId: row.id,
      actor: actorFor(args.actorId),
      data: {
        cycleId: args.cycleId,
        userId: row.userId,
        domainId: row.domainId,
        interviewRoundId: row.interviewRoundId,
        source: args.source,
      },
      request: args.request,
    })),
      );
    }
    return created;
  });
}

export async function removeInterviewers(
  args: {
    cycleId: string;
    where: Prisma.CycleInterviewerWhereInput;
    source: RosterSource;
    actorId?: string;
    request?: Request;
  },
  tx?: EventTx,
) {
  return withEventsTx(tx, async (db) => {
    const rows = await db.cycleInterviewer.findMany({
      where: { ...args.where, applicationCycleId: args.cycleId },
      select: { id: true, userId: true, domainId: true, interviewRoundId: true },
    });
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    await db.interviewAssignment.deleteMany({ where: { cycleInterviewerId: { in: ids } } });
    await db.cycleInterviewer.deleteMany({ where: { id: { in: ids } } });
    for (let i = 0; i < rows.length; i += MAX_EMIT_MANY) {
      await emitMany(
        db,
        rows.slice(i, i + MAX_EMIT_MANY).map((row) => ({
      type: "hiring.cycle.interviewer.removed" as const,
      entityId: row.id,
      actor: actorFor(args.actorId),
      data: {
        cycleId: args.cycleId,
        userId: row.userId,
        domainId: row.domainId,
        interviewRoundId: row.interviewRoundId,
        source: args.source,
      },
      request: args.request,
    })),
      );
    }
    return rows;
  });
}
