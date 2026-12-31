import type { Level } from "./eligibility";
import { notifyAdminsOfLevelAdvance } from "~/lib/promotion-notify.server";
import { SYSTEM, afterCommit, emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";

// Client-safe items (Level type, ALLOWED_LEVELS, parseLevel) are in
// ./eligibility.ts — keep them imported from there in route components so
// React Router's *.server treeshake doesn't trip on client code.

export const NOT_A_LEVELED_DOMAIN = "That domain doesn't have levels.";

export async function isLeveledDomain(domainId: string): Promise<boolean> {
  return (await prisma.domain.count({ where: { id: domainId, isSystem: false } })) > 0;
}

export async function addOrUpdateEligibility(
  args: {
    userId: string;
    domainId: string;
    level: Level;
    actorId: string | null;
    cycleId?: string | null;
    request?: Request;
  },
  tx?: EventTx,
) {
  return withEventsTx(tx, async (db) => {
    const where = { userId_domainId: { userId: args.userId, domainId: args.domainId } };
    const prior = await db.domainEligibility.findUnique({ where, select: { level: true } });
    const row = await db.domainEligibility.upsert({
      where,
      update: { level: args.level, promotedBy: args.actorId, promotedAt: new Date() },
      create: {
        userId: args.userId,
        domainId: args.domainId,
        level: args.level,
        promotedBy: args.actorId,
      },
    });
    if (prior?.level !== args.level) {
      await emit(db, {
        type: "member.eligibility.set",
        entityId: args.userId,
        actor: args.actorId ? memberActor(args.actorId) : SYSTEM,
        data: { domainId: args.domainId, level: args.level, from: prior?.level ?? null },
        auditMetadata: { cycleId: args.cycleId ?? null },
        request: args.request,
      });
    }
    return row;
  });
}

// Notifies admins on a genuine pay-level advancement (issue #1001); a first
// grant stays silent, as does the hiring/auto-promote path that calls
// addOrUpdateEligibility directly.
export async function applyEligibilityWithNotify(
  args: {
    userId: string;
    domainId: string;
    level: Level;
    actorId: string;
    cycleId?: string | null;
    request?: Request;
  },
  tx?: EventTx,
) {
  const prior = await prisma.domainEligibility.findUnique({
    where: { userId_domainId: { userId: args.userId, domainId: args.domainId } },
    select: { level: true },
  });
  const row = await addOrUpdateEligibility(args, tx);
  afterCommit(() => {
    void notifyAdminsOfLevelAdvance({
      userId: args.userId,
      domainId: args.domainId,
      from: prior?.level ?? null,
      to: args.level,
      actorId: args.actorId,
    }).catch((err) => console.error("promotion notify (eligibility) failed", err));
  });
  return row;
}

export async function removeEligibility(
  /** Pass userId to only delete the row if it belongs to that member. */
  args: { id: string; userId?: string; actorId: string; request?: Request },
  tx?: EventTx,
) {
  await withEventsTx(tx, async (db) => {
    const row = await db.domainEligibility.findUnique({
      where: { id: args.id },
      select: { userId: true, domainId: true, level: true },
    });
    if (!row || (args.userId && row.userId !== args.userId)) return;
    const { count } = await db.domainEligibility.deleteMany({ where: { id: args.id } });
    if (count === 0) return;
    await emit(db, {
      type: "member.eligibility.removed",
      entityId: row.userId,
      actor: memberActor(args.actorId),
      data: { domainId: row.domainId, level: row.level },
      request: args.request,
    });
  });
}
