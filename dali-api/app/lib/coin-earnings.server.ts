import { prisma } from "~/lib/db.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import type { EventRow } from "~/lib/events/types";
import { earningFor, type EarnReason } from "~/components/alumni-game/earning";
import { dateToTermCode } from "~/lib/terms.shared";

export const COIN_EVENT_TYPES = [
  "blog_post.published",
  "gallery_post.created",
  "community.coffee_chat.responded",
  "education.certificate.issued",
  "education.attendance.updated",
  "journey.progress.step_completed",
  "opportunity.post.created",
] as const;

const CURSOR_ID = "events";
const BATCH = 200;

export type CoinAward = { userId: string; reason: EarnReason; sourceKey: string };

function field(data: unknown, key: string): unknown {
  return data && typeof data === "object" ? (data as Record<string, unknown>)[key] : undefined;
}

export async function awardsFor(event: EventRow): Promise<CoinAward[]> {
  const id = event.entityId;
  switch (event.type) {
    case "blog_post.published": {
      const post = await prisma.blogPost.findUnique({ where: { id }, select: { authorId: true } });
      return post ? [{ userId: post.authorId, reason: "story", sourceKey: `story:${id}` }] : [];
    }
    case "gallery_post.created": {
      const post = await prisma.galleryPost.findUnique({ where: { id }, select: { authorId: true, hiddenAt: true } });
      return post && !post.hiddenAt ? [{ userId: post.authorId, reason: "photo", sourceKey: `photo:${id}` }] : [];
    }
    case "community.coffee_chat.responded": {
      if (field(event.data, "accepted") !== true) return [];
      const invite = await prisma.coffeeChatInvite.findUnique({ where: { id }, select: { recipientId: true, kind: true } });
      if (!invite) return [];
      const reason = invite.kind === "ResumeReview" ? "resume_review" : "coffee_chat";
      return [{ userId: invite.recipientId, reason, sourceKey: `chat:${id}` }];
    }
    case "education.certificate.issued": {
      const userId = field(event.data, "userId");
      return typeof userId === "string" ? [{ userId, reason: "workshop", sourceKey: `certificate:${id}` }] : [];
    }
    case "education.attendance.updated": {
      const present = await prisma.educationAttendance.findMany({
        where: { sessionId: id, status: "Present" },
        select: { application: { select: { applicantUserId: true } } },
      });
      return present.map((a) => ({
        userId: a.application.applicantUserId,
        reason: "workshop_session" as const,
        sourceKey: `session:${id}`,
      }));
    }
    case "journey.progress.step_completed": {
      const keys = field(event.data, "keys");
      if (!event.actorId || !Array.isArray(keys)) return [];
      return keys
        .filter((k): k is string => typeof k === "string")
        .map((k) => ({ userId: event.actorId!, reason: "journey_step" as const, sourceKey: `journey:${id}:${k}` }));
    }
    case "opportunity.post.created": {
      if (field(event.data, "kind") !== "Job") return [];
      const post = await prisma.opportunityPost.findUnique({ where: { id }, select: { authorId: true } });
      return post?.authorId ? [{ userId: post.authorId, reason: "job_post", sourceKey: `job:${id}` }] : [];
    }
    default:
      return [];
  }
}

export async function grantCoins(award: CoinAward, now: Date): Promise<number> {
  const rule = earningFor(award.reason);
  return prisma.$transaction(async (tx) => {
    const seen = await tx.coinGrant.findUnique({
      where: { userId_sourceKey: { userId: award.userId, sourceKey: award.sourceKey } },
      select: { id: true },
    });
    if (seen) return 0;
    const term = dateToTermCode(now);
    const paidThisTerm = await tx.coinGrant.findFirst({
      where: { userId: award.userId, reason: award.reason, term },
      select: { id: true },
    });
    if (paidThisTerm) return 0;
    const { count } = await tx.pixelAvatar.updateMany({
      where: { userId: award.userId },
      data: { coins: { increment: rule.coins } },
    });
    await tx.coinGrant.create({
      data: { ...award, amount: rule.coins, term, createdAt: now, claimedAt: count > 0 ? now : null },
    });
    return rule.coins;
  });
}

export async function claimCoinGrants(userId: string, now: Date): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const waiting = await tx.coinGrant.findMany({ where: { userId, claimedAt: null }, select: { id: true, amount: true } });
    if (waiting.length === 0) return 0;
    const total = waiting.reduce((sum, g) => sum + g.amount, 0);
    await tx.coinGrant.updateMany({ where: { id: { in: waiting.map((g) => g.id) } }, data: { claimedAt: now } });
    await tx.pixelAvatar.update({ where: { userId }, data: { coins: { increment: total } } });
    return total;
  });
}

export async function runCoinEarnings(ctx: JobContext): Promise<JobResult> {
  const cursor = await prisma.coinEarningCursor.findUnique({ where: { id: CURSOR_ID } });
  if (!cursor) {
    const last = await prisma.event.findFirst({
      where: { position: { not: null } },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    await prisma.coinEarningCursor.create({ data: { id: CURSOR_ID, position: last?.position ?? 0n } });
    return { items: 0, note: "Started counting from now" };
  }

  const events = (await prisma.event.findMany({
    where: { position: { gt: cursor.position }, type: { in: [...COIN_EVENT_TYPES] } },
    orderBy: { position: "asc" },
    take: BATCH,
  })) as EventRow[];

  const failures = jobFailures("coin-earnings");
  let paid = 0;
  let reached = cursor.position;
  for (const event of events) {
    try {
      for (const award of await awardsFor(event)) {
        if ((await grantCoins(award, ctx.now)) > 0) paid += 1;
      }
      reached = event.position!;
    } catch (err) {
      failures.record(`event ${event.id}`, err);
      break;
    }
  }
  if (reached !== cursor.position) {
    await prisma.coinEarningCursor.update({ where: { id: CURSOR_ID }, data: { position: reached } });
  }
  return { items: paid, ...failures.result() };
}
