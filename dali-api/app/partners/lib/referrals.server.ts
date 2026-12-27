// Server-only helpers for the Partner Bounty referral program.
// Member flow lives under /refer/*; Core triage under /core/partners/referrals.
// See referral-quiz.ts for the quiz content.

import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import type { PartnerReferralTier } from "~/generated/prisma/enums";
import { notifyPartners } from "./partner-notify.server";
import { REFERRAL_TIER_LABEL } from "./referral-quiz";
import { referralStatus, type ReferralStatus } from "./referral-status";

export async function hasPassedReferralQuiz(userId: string): Promise<boolean> {
  const row = await prisma.partnerReferralQuizPass.findUnique({
    where: { userId },
    select: { id: true },
  });
  return !!row;
}

// Record a pass. Called after the quiz action grades every answer correct.
// `attempts` is incremented when the member had a prior failed try in this
// session (the client posts a hint); the row itself is one-per-user.
export async function recordReferralQuizPass(opts: {
  userId: string;
  attempts: number;
}): Promise<void> {
  await prisma.partnerReferralQuizPass.upsert({
    where: { userId: opts.userId },
    create: {
      userId: opts.userId,
      attempts: Math.max(1, opts.attempts),
    },
    update: {},
  });
}

export type CreateReferralInput = {
  referredByUserId: string;
  tier: PartnerReferralTier;
  partnerName: string;
  partnerEmail?: string | null;
  partnerAffiliation?: string | null;
  partnerOrgName?: string | null;
  context: string;
  pitchBody?: string | null;
};

export async function createPartnerReferral(
  input: CreateReferralInput,
): Promise<{ id: string }> {
  const referral = await withEvents(async (tx) => {
    const row = await tx.partnerReferral.create({
      data: {
        referredByUserId: input.referredByUserId,
        tier: input.tier,
        partnerName: input.partnerName.trim(),
        partnerEmail: input.partnerEmail?.trim() || null,
        partnerAffiliation: input.partnerAffiliation?.trim() || null,
        partnerOrgName: input.partnerOrgName?.trim() || null,
        context: input.context.trim(),
        // Pitch body only applies on the FullPitch tier; coerce others to null
        // even if the client somehow posted one.
        pitchBody:
          input.tier === "FullPitch" ? (input.pitchBody?.trim() || null) : null,
      },
      select: { id: true },
    });
    await emit(tx, {
      type: "partner.referral.submitted",
      entityId: row.id,
      actor: memberActor(input.referredByUserId),
      data: { tier: input.tier },
    });
    return row;
  });

  const referrer = await prisma.user.findUnique({
    where: { id: input.referredByUserId },
    select: { firstName: true, lastName: true },
  });
  const referrerName = referrer
    ? `${referrer.firstName} ${referrer.lastName}`.trim()
    : "A member";

  await notifyPartners({
    eventType: "partner.referral_received",
    title: `${REFERRAL_TIER_LABEL[input.tier]}: ${input.partnerName.trim()}`,
    body: `From ${referrerName}`,
    link: `/core/partners/referrals/${referral.id}`,
    createdByUserId: input.referredByUserId,
  });

  return referral;
}

export type ReferralListRow = {
  id: string;
  createdAt: string;
  tier: PartnerReferralTier;
  partnerName: string;
  partnerEmail: string | null;
  partnerOrgName: string | null;
  referrerName: string;
  reachedOutAt: string | null;
  status: ReferralStatus;
};

export async function listReferralsForCore(): Promise<ReferralListRow[]> {
  const rows = await prisma.partnerReferral.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      tier: true,
      partnerName: true,
      partnerEmail: true,
      partnerOrgName: true,
      reachedOutAt: true,
      partnerApplicationId: true,
      referredBy: {
        select: { firstName: true, lastName: true },
      },
    },
  });
  const appIds = rows.flatMap((r) => (r.partnerApplicationId ? [r.partnerApplicationId] : []));
  const apps = appIds.length
    ? await prisma.partnerApplication.findMany({
        where: { id: { in: appIds } },
        select: { id: true, resultingProjectId: true },
      })
    : [];
  const projectByApp = new Map(apps.map((a) => [a.id, a.resultingProjectId]));
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    tier: r.tier,
    partnerName: r.partnerName,
    partnerEmail: r.partnerEmail,
    partnerOrgName: r.partnerOrgName,
    referrerName: `${r.referredBy.firstName} ${r.referredBy.lastName}`.trim(),
    reachedOutAt: r.reachedOutAt?.toISOString() ?? null,
    status: referralStatus({
      reachedOutAt: r.reachedOutAt,
      partnerApplicationId: r.partnerApplicationId,
      resultingProjectId: r.partnerApplicationId ? (projectByApp.get(r.partnerApplicationId) ?? null) : null,
    }),
  }));
}

export type ReferralDetail = {
  id: string;
  createdAt: string;
  tier: PartnerReferralTier;
  partnerName: string;
  partnerEmail: string | null;
  partnerAffiliation: string | null;
  partnerOrgName: string | null;
  context: string;
  pitchBody: string | null;
  coreNotes: string | null;
  reachedOutAt: string | null;
  partnerApplicationId: string | null;
  status: ReferralStatus;
  referredBy: {
    id: string;
    firstName: string;
    lastName: string;
    daliEmail: string | null;
  };
  reachedOutBy: {
    id: string;
    firstName: string;
    lastName: string;
  } | null;
};

export async function getReferralForCore(
  id: string,
): Promise<ReferralDetail | null> {
  const row = await prisma.partnerReferral.findUnique({
    where: { id },
    include: {
      referredBy: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          daliEmail: true,
        },
      },
      reachedOutBy: {
        select: { id: true, firstName: true, lastName: true },
      },
    },
  });
  if (!row) return null;
  const linked = row.partnerApplicationId
    ? await prisma.partnerApplication.findUnique({
        where: { id: row.partnerApplicationId },
        select: { resultingProjectId: true },
      })
    : null;
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    tier: row.tier,
    partnerName: row.partnerName,
    partnerEmail: row.partnerEmail,
    partnerAffiliation: row.partnerAffiliation,
    partnerOrgName: row.partnerOrgName,
    context: row.context,
    pitchBody: row.pitchBody,
    coreNotes: row.coreNotes,
    reachedOutAt: row.reachedOutAt?.toISOString() ?? null,
    partnerApplicationId: row.partnerApplicationId,
    status: referralStatus({
      reachedOutAt: row.reachedOutAt,
      partnerApplicationId: row.partnerApplicationId,
      resultingProjectId: linked?.resultingProjectId ?? null,
    }),
    referredBy: row.referredBy,
    reachedOutBy: row.reachedOutBy,
  };
}

export async function updateReferralCoreNotes(opts: {
  id: string;
  coreNotes: string | null;
}): Promise<void> {
  await prisma.partnerReferral.update({
    where: { id: opts.id },
    data: { coreNotes: opts.coreNotes },
  });
}

export async function setReferralReachedOut(opts: {
  id: string;
  reached: boolean;
  actorUserId: string;
}): Promise<void> {
  await withEvents(async (tx) => {
    await tx.partnerReferral.update({
      where: { id: opts.id },
      data: {
        reachedOutAt: opts.reached ? new Date() : null,
        reachedOutByUserId: opts.reached ? opts.actorUserId : null,
      },
    });
    await emit(tx, {
      type: "partner.referral.updated",
      entityId: opts.id,
      actor: memberActor(opts.actorUserId),
      data: { reachedOut: opts.reached },
    });
  });
}

export async function restoreReferralReachedOut(opts: {
  id: string;
  reachedOutAt: Date;
  reachedOutByUserId: string | null;
  actorUserId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  return withEvents(async (tx) => {
    const person = opts.reachedOutByUserId
      ? await tx.user.findUnique({ where: { id: opts.reachedOutByUserId }, select: { id: true } })
      : null;
    const { count } = await tx.partnerReferral.updateMany({
      where: { id: opts.id, reachedOutAt: null },
      data: { reachedOutAt: opts.reachedOutAt, reachedOutByUserId: person?.id ?? null },
    });
    if (count === 0) return { ok: false, error: "This referral has changed since. Reload to see it." };
    await emit(tx, {
      type: "partner.referral.updated",
      entityId: opts.id,
      actor: memberActor(opts.actorUserId),
      data: { reachedOut: true },
    });
    return { ok: true };
  });
}
