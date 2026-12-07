import { prisma } from "~/lib/db.server";
import type { Prisma, AttendanceStatus } from "~/generated/prisma/client";
import { currentTerm, currentTermMemberWhere } from "~/lib/roles";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { notify } from "~/lib/notify.server";

// Continuing-education credit ledger. Policy: every lab member earns ≥1 CE
// credit per term; a `Present` attendance mark grants one (idempotent via
// @@unique([userId, sessionId])); un-marking revokes the derived row. Manual
// Core grants (sessionId null, reason set) cover the async CEC check-in path
// and special cases. Compliance is display-only — nothing hard-blocks on it.

/**
 * The Term a session date belongs to: the containing term, else the next
 * upcoming one (mirrors currentTerm()'s roll-forward so inter-term-gap
 * sessions don't fall into a void). Attribution is decided once, at grant
 * time, and frozen on the ledger row.
 */
export async function termForDate(
  tx: Prisma.TransactionClient,
  date: Date,
): Promise<{ id: string } | null> {
  const containing = await tx.term.findFirst({
    where: { startDate: { lte: date }, endDate: { gte: date } },
    orderBy: { sortKey: "desc" },
    select: { id: true },
  });
  if (containing) return containing;
  return tx.term.findFirst({
    where: { startDate: { gt: date } },
    orderBy: { sortKey: "asc" },
    select: { id: true },
  });
}

/**
 * Keep the ledger in sync with an attendance mark, inside the attendance
 * save transaction. Present → grant (upsert); anything else → revoke the
 * attendance-derived row. Manual grants are untouched (they have no
 * sessionId). No-ops silently when the Term table is empty.
 */
export async function syncCreditForAttendance(
  tx: EventTx,
  args: {
    userId: string;
    sessionId: string;
    status: AttendanceStatus | null;
    sessionDate: Date;
    actorId: string;
    request?: Request;
  },
): Promise<void> {
  const actor = memberActor(args.actorId);
  if (args.status === "Present") {
    const existing = await tx.cECredit.findUnique({
      where: { userId_sessionId: { userId: args.userId, sessionId: args.sessionId } },
      select: { id: true },
    });
    if (existing) return;
    const term = await termForDate(tx, args.sessionDate);
    if (!term) return;
    const credit = await tx.cECredit.create({
      data: { userId: args.userId, termId: term.id, sessionId: args.sessionId },
      select: { id: true },
    });
    await emit(tx, {
      type: "education.cecredit.earned",
      entityId: credit.id,
      actor,
      data: { userId: args.userId, termId: term.id, source: "attendance", sessionId: args.sessionId },
      request: args.request,
    });
  } else {
    const gone = await tx.cECredit.findMany({
      where: { userId: args.userId, sessionId: args.sessionId },
      select: { id: true },
    });
    if (gone.length === 0) return;
    await tx.cECredit.deleteMany({ where: { id: { in: gone.map((c) => c.id) } } });
    for (const credit of gone) {
      await emit(tx, {
        type: "education.cecredit.lapsed",
        entityId: credit.id,
        actor,
        data: { userId: args.userId, sessionId: args.sessionId },
        request: args.request,
      });
    }
  }
}

export async function grantTeachingCredits(
  tx: EventTx,
  args: { userIds: string[]; termId: string; offeringId: string; offeringTitle: string; actorId: string; request?: Request },
): Promise<void> {
  for (const userId of args.userIds) {
    const credit = await tx.cECredit.create({
      data: {
        userId,
        termId: args.termId,
        grantedById: args.actorId,
        reason: `Taught ${args.offeringTitle}`,
      },
      select: { id: true },
    });
    await emit(tx, {
      type: "education.cecredit.earned",
      entityId: credit.id,
      actor: memberActor(args.actorId),
      data: { userId, termId: args.termId, source: "teaching", offeringId: args.offeringId },
      request: args.request,
    });
  }
}

export async function grantManualCredit(args: {
  userId: string;
  termId: string;
  reason: string;
  actorId: string;
  request?: Request;
}, tx?: EventTx): Promise<{ ok: true } | { error: string; status: number }> {
  const reason = args.reason.trim();
  if (!reason) return { error: "A reason is required for manual grants", status: 400 };
  const [user, term] = await Promise.all([
    prisma.user.findUnique({ where: { id: args.userId }, select: { id: true } }),
    prisma.term.findUnique({ where: { id: args.termId }, select: { id: true } }),
  ]);
  if (!user || !term) return { error: "Member or term not found", status: 404 };
  await withEventsTx(tx, async (db) => {
    const credit = await db.cECredit.create({
      data: {
        userId: args.userId,
        termId: args.termId,
        grantedById: args.actorId,
        reason,
      },
      select: { id: true },
    });
    await emit(db, {
      type: "education.cecredit.granted",
      entityId: credit.id,
      actor: memberActor(args.actorId),
      data: { userId: args.userId, termId: args.termId },
      auditTargetId: args.userId,
      request: args.request,
      auditMetadata: { reason },
    });
  });
  return { ok: true };
}

/** Revoke a MANUAL credit. Attendance-derived rows revoke via attendance. */
export async function revokeManualCredit(args: {
  creditId: string;
  actorId: string;
  request?: Request;
}, tx?: EventTx): Promise<{ ok: true } | { error: string; status: number }> {
  const credit = await prisma.cECredit.findUnique({
    where: { id: args.creditId },
    select: { id: true, sessionId: true, userId: true },
  });
  if (!credit) return { error: "Credit not found", status: 404 };
  if (credit.sessionId !== null)
    return {
      error: "Attendance-derived credits revoke by un-marking the attendance",
      status: 400,
    };
  await withEventsTx(tx, async (db) => {
    await db.cECredit.delete({ where: { id: args.creditId } });
    await emit(db, {
      type: "education.cecredit.revoked",
      entityId: args.creditId,
      actor: memberActor(args.actorId),
      data: { userId: credit.userId },
      auditTargetId: credit.userId,
      request: args.request,
    });
  });
  return { ok: true };
}

export async function creditHistory(userId: string) {
  const credits = await prisma.cECredit.findMany({
    where: { userId },
    orderBy: { grantedAt: "desc" },
    select: {
      id: true,
      grantedAt: true,
      reason: true,
      sessionId: true,
      term: { select: { code: true } },
      session: {
        select: {
          sequence: true,
          offering: { select: { title: true } },
        },
      },
      grantedBy: { select: { firstName: true, lastName: true } },
    },
  });
  return credits.map((c) => ({
    id: c.id,
    grantedAt: c.grantedAt,
    termCode: c.term.code,
    source: c.session
      ? `Attended ${c.session.offering.title} (session ${c.session.sequence})`
      : (c.reason ?? "Manual grant"),
    manual: c.sessionId === null,
    grantedByName: c.grantedBy
      ? `${c.grantedBy.firstName} ${c.grantedBy.lastName}`.trim()
      : null,
  }));
}

/**
 * The caller's own CE standing for the current term, for a member-facing
 * surface ("you have N of 1 this term"). Returns null when there's no current
 * term or the user is exempt (full-time staff or an alum), so callers can hide the strip.
 */
export async function myCreditStanding(userId: string) {
  const term = await currentTerm();
  if (!term) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { membershipStatus: true, adminMembership: { select: { isStaff: true } } },
  });
  if (user?.adminMembership?.isStaff || user?.membershipStatus === "Alumni") return null;
  const credits = await prisma.cECredit.count({
    where: { userId, termId: term.id },
  });
  return { termCode: term.code, credits, compliant: credits >= 1 };
}

/**
 * Per-member credit counts for one term across current lab members —
 * the Core end-of-term compliance view. Display-only.
 */
export async function complianceForTerm(termId: string) {
  // Full-time staff are exempt from the ≥1-credit-per-term policy — drop them
  // from the roster so they're never surfaced as non-compliant. Scoped here
  // rather than in the shared currentTermMemberWhere() (staff should stay in
  // calendar/announcement pickers).
  const members = await prisma.user.findMany({
    where: {
      ...(await currentTermMemberWhere()),
      NOT: { adminMembership: { isStaff: true } },
    },
    select: { id: true, firstName: true, lastName: true },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  const counts = await prisma.cECredit.groupBy({
    by: ["userId"],
    where: { termId, userId: { in: members.map((m) => m.id) } },
    _count: { _all: true },
  });
  const countByUser = new Map(counts.map((c) => [c.userId, c._count._all]));
  return members.map((m) => ({
    userId: m.id,
    name: `${m.firstName} ${m.lastName}`.trim(),
    credits: countByUser.get(m.id) ?? 0,
    compliant: (countByUser.get(m.id) ?? 0) >= 1,
  }));
}

/**
 * Nudge every member who still owes a CE credit this term (in-app; email per
 * preference). Core-gated at the route. Returns how many were reminded.
 */
export async function remindNonCompliant(args: {
  termId: string;
  actorId: string;
}): Promise<{ reminded: number }> {
  const [rows, term] = await Promise.all([
    complianceForTerm(args.termId),
    prisma.term.findUnique({ where: { id: args.termId }, select: { code: true } }),
  ]);
  const targets = rows.filter((r) => !r.compliant);
  if (targets.length === 0) return { reminded: 0 };
  await notify({
    eventType: "education.ce_reminder",
    createdByUserId: args.actorId,
    message: {
      vars: { itemTitle: term?.code ?? "this term" },
    },
    recipients: targets.map((t) => ({ userId: t.userId, link: "/education" })),
  });
  return { reminded: targets.length };
}
