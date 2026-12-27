import { prisma } from "~/lib/db.server";
import { resolvePhotoUrl } from "~/lib/photo";
import type {
  Prisma,
  AttendanceStatus,
  CECompletion,
  OfferingType,
} from "~/generated/prisma/client";
import {
  CE_EARNED_ADMIN,
  CE_EARNED_NONE,
  CE_OFFERING_TYPES,
  ceState,
  isCeComplete,
  isCeExempt,
  termClosesAt,
  type CeState,
} from "~/education/lib/ce-status";
import { currentTerm, currentTermMemberWhere } from "~/lib/roles";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { logAuditEvent } from "~/lib/audit";
import { notify } from "~/lib/notify.server";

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

export async function termForOffering(
  tx: Prisma.TransactionClient,
  offeringId: string,
): Promise<{ id: string } | null> {
  const offering = await tx.educationOffering.findUnique({
    where: { id: offeringId },
    select: { startsAt: true, registrationOpensAt: true },
  });
  if (!offering) return null;
  return termForDate(tx, offering.startsAt ?? offering.registrationOpensAt);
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

export type CeAttendedSession = {
  sessionId: string;
  offeringId: string;
  sequence: number;
  offeringTitle: string;
  offeringType: OfferingType;
  date: Date;
  addedByAdmin: boolean;
};

export type CeGrant = {
  creditId: string;
  reason: string | null;
  grantedByName: string | null;
};

export type CeReflectionView = {
  id: string;
  sessionId: string | null;
  body: string;
  createdAt: Date;
  updatedAt: Date;
};

export type CeStatusRow = {
  userId: string;
  name: string;
  photoUrl: string | null;
  attended: CeAttendedSession[];
  grants: CeGrant[];
  reflection: CeReflectionView | null;
  completion: CECompletion | null;
  note: string | null;
  earnedFrom: string;
  state: CeState;
  credits: number;
  compliant: boolean;
};

async function termRosterWhere(termId: string): Promise<Prisma.UserWhereInput> {
  const current = await currentTerm();
  const roster: Prisma.UserWhereInput =
    current?.id === termId
      ? await currentTermMemberWhere()
      : {
          daliMember: { isNot: null },
          OR: [
            { coreAssignments: { some: { termId } } },
            { projectAssignments: { some: { termId } } },
          ],
        };
  return { ...roster, NOT: { adminMembership: { isStaff: true } } };
}

function earnedFromValue(attended: CeAttendedSession[], grants: CeGrant[]): string {
  if (attended[0]) return attended[0].offeringId;
  return grants.length > 0 ? CE_EARNED_ADMIN : CE_EARNED_NONE;
}

async function statusRows(
  termId: string,
  users: { id: string; firstName: string; lastName: string; photoUrl: string | null }[],
): Promise<CeStatusRow[]> {
  const userIds = users.map((u) => u.id);
  const [credits, reflections, overrides] = await Promise.all([
    prisma.cECredit.findMany({
      where: { termId, userId: { in: userIds } },
      orderBy: { grantedAt: "asc" },
      select: {
        id: true,
        userId: true,
        reason: true,
        sessionId: true,
        grantedById: true,
        session: {
          select: {
            datetime: true,
            sequence: true,
            offeringId: true,
            offering: { select: { title: true, type: true } },
          },
        },
        grantedBy: { select: { firstName: true, lastName: true } },
      },
    }),
    prisma.cEReflection.findMany({
      where: { termId, userId: { in: userIds } },
      select: { id: true, userId: true, sessionId: true, body: true, createdAt: true, updatedAt: true },
    }),
    prisma.cETermOverride.findMany({
      where: { termId, userId: { in: userIds } },
      select: { userId: true, completion: true, note: true },
    }),
  ]);
  const reflectionByUser = new Map(reflections.map((r) => [r.userId, r]));
  const overrideByUser = new Map(overrides.map((o) => [o.userId, o]));

  return users.map((u) => {
    const mine = credits.filter((c) => c.userId === u.id);
    const attended: CeAttendedSession[] = mine
      .filter((c) => c.session && CE_OFFERING_TYPES.includes(c.session.offering.type))
      .map((c) => ({
        sessionId: c.sessionId!,
        offeringId: c.session!.offeringId,
        sequence: c.session!.sequence,
        offeringTitle: c.session!.offering.title,
        offeringType: c.session!.offering.type,
        date: c.session!.datetime,
        addedByAdmin: c.grantedById !== null,
      }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    const grants: CeGrant[] = mine
      .filter((c) => c.sessionId === null)
      .map((c) => ({
        creditId: c.id,
        reason: c.reason,
        grantedByName: c.grantedBy
          ? `${c.grantedBy.firstName} ${c.grantedBy.lastName}`.trim()
          : null,
      }));
    const r = reflectionByUser.get(u.id);
    const reflection = r
      ? { id: r.id, sessionId: r.sessionId, body: r.body, createdAt: r.createdAt, updatedAt: r.updatedAt }
      : null;
    const override = overrideByUser.get(u.id);
    const state = ceState({
      hasCredit: attended.length > 0 || grants.length > 0,
      reflected: reflection !== null,
      completion: override?.completion ?? null,
    });
    return {
      userId: u.id,
      name: `${u.firstName} ${u.lastName}`.trim(),
      photoUrl: u.photoUrl,
      attended,
      grants,
      reflection,
      completion: override?.completion ?? null,
      note: override?.note ?? null,
      earnedFrom: earnedFromValue(attended, grants),
      state,
      credits: mine.length,
      compliant: isCeComplete(state),
    };
  });
}

/** Every member on the selected term's roster (staff exempt) with their CE state. */
export async function complianceForTerm(termId: string): Promise<CeStatusRow[]> {
  const users = await prisma.user.findMany({
    where: await termRosterWhere(termId),
    select: { id: true, firstName: true, lastName: true, photoUrl: true },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  return statusRows(termId, users);
}

/** The member's own CE status for a term; null for full-time staff and alumni (exempt). */
export async function myCeStatus(userId: string, termId: string): Promise<CeStatusRow | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      photoUrl: true,
      membershipStatus: true,
      adminMembership: { select: { isStaff: true } },
    },
  });
  if (!user || isCeExempt({ isStaff: user.adminMembership?.isStaff === true, isAlum: user.membershipStatus === "Alumni" }))
    return null;
  const [row] = await statusRows(termId, [user]);
  return { ...row, photoUrl: await resolvePhotoUrl(row.photoUrl) };
}

/** Current-term standing for the /education header line and MCP. */
export async function myCreditStanding(userId: string) {
  const term = await currentTerm();
  if (!term) return null;
  const row = await myCeStatus(userId, term.id);
  if (!row) return null;
  return {
    termId: term.id,
    termCode: term.code,
    credits: row.credits,
    attended: row.attended.length > 0 || row.grants.length > 0,
    reflectionSubmitted: row.reflection !== null,
    state: row.state,
    compliant: row.compliant,
  };
}

/**
 * Workshops and miniseries with a session during the term, for Core's picker.
 * firstSessionId is where an admin-added credit is recorded.
 */
export async function ceOfferingsForTerm(termId: string) {
  const term = await prisma.term.findUnique({
    where: { id: termId },
    select: { startDate: true, endDate: true },
  });
  if (!term) return [];
  const sessions = await prisma.educationSession.findMany({
    where: {
      datetime: { gte: term.startDate, lt: termClosesAt(term.endDate) },
      offering: { type: { in: CE_OFFERING_TYPES } },
    },
    orderBy: { datetime: "asc" },
    select: {
      id: true,
      offeringId: true,
      offering: { select: { title: true, type: true } },
    },
  });
  const byOffering = new Map<
    string,
    { offeringId: string; offeringTitle: string; offeringType: OfferingType; firstSessionId: string }
  >();
  for (const s of sessions) {
    if (byOffering.has(s.offeringId)) continue;
    byOffering.set(s.offeringId, {
      offeringId: s.offeringId,
      offeringTitle: s.offering.title,
      offeringType: s.offering.type,
      firstSessionId: s.id,
    });
  }
  return [...byOffering.values()];
}

/**
 * Save the member's one reflection for the term, about a workshop or
 * miniseries they attended (offeringId) or, with null, their admin grant.
 */
export async function submitReflection(args: {
  userId: string;
  termId: string;
  offeringId: string | null;
  body: string;
  now?: Date;
}): Promise<{ ok: true } | { error: string; status: number }> {
  const body = args.body.trim();
  if (!body) return { error: "Write what you learned before submitting.", status: 400 };
  if (body.length > 5000) return { error: "Keep it under 5,000 characters.", status: 400 };
  const term = await prisma.term.findUnique({
    where: { id: args.termId },
    select: { id: true, endDate: true },
  });
  if (!term) return { error: "Term not found", status: 404 };
  if (termClosesAt(term.endDate) <= (args.now ?? new Date()))
    return { error: "This term has ended, so its reflection can't change.", status: 400 };
  const offeringId = args.offeringId || null;
  const credit = await prisma.cECredit.findFirst({
    where: offeringId
      ? {
          userId: args.userId,
          termId: args.termId,
          session: { offeringId, offering: { type: { in: CE_OFFERING_TYPES } } },
        }
      : { userId: args.userId, termId: args.termId, sessionId: null },
    orderBy: { grantedAt: "asc" },
    select: { sessionId: true },
  });
  if (!credit)
    return {
      error: "Pick a workshop or miniseries you attended this term.",
      status: 400,
    };
  const sessionId = credit.sessionId;
  await prisma.cEReflection.upsert({
    where: { userId_termId: { userId: args.userId, termId: args.termId } },
    create: { userId: args.userId, termId: args.termId, sessionId, body },
    update: { sessionId, body },
  });
  return { ok: true };
}

export type CeCompletionChoice = "auto" | CECompletion;

/**
 * Core's edit of one member's CE for a term: where the credit came from and
 * whether it's complete. Credits from real check-ins are never removed here.
 */
export async function saveCeEdit(args: {
  userId: string;
  termId: string;
  earnedFrom: string;
  completion: CeCompletionChoice;
  note: string;
  actorId: string;
  request?: Request;
}): Promise<{ ok: true } | { error: string; status: number }> {
  if (!["auto", "Complete", "NotComplete"].includes(args.completion))
    return { error: "Pick how completion is set", status: 400 };
  const note = args.note.trim() || null;
  if (note && note.length > 1000) return { error: "Keep the note under 1,000 characters.", status: 400 };
  const [row, term] = await Promise.all([
    myCeStatus(args.userId, args.termId),
    prisma.term.findUnique({ where: { id: args.termId }, select: { id: true } }),
  ]);
  if (!row || !term) return { error: "Member or term not found", status: 404 };

  const offerings = await ceOfferingsForTerm(args.termId);
  const earnedChanged = args.earnedFrom !== row.earnedFrom;
  const pickedOffering =
    args.earnedFrom === CE_EARNED_ADMIN || args.earnedFrom === CE_EARNED_NONE
      ? null
      : (offerings.find((o) => o.offeringId === args.earnedFrom) ?? null);
  if (
    earnedChanged &&
    args.earnedFrom !== CE_EARNED_ADMIN &&
    args.earnedFrom !== CE_EARNED_NONE &&
    !pickedOffering
  )
    return { error: "Pick a workshop or miniseries from this term.", status: 400 };

  const checkedIn = row.attended.filter((a) => !a.addedByAdmin);
  if (earnedChanged && args.earnedFrom === CE_EARNED_NONE && checkedIn.length > 0)
    return {
      error: "This member checked in at a session. Change that in the offering's attendance.",
      status: 400,
    };

  const actor = memberActor(args.actorId);
  await withEventsTx(undefined, async (tx) => {
    if (earnedChanged) {
      const adminAdded = await tx.cECredit.findMany({
        where: { userId: args.userId, termId: args.termId, grantedById: { not: null } },
        select: { id: true, sessionId: true, session: { select: { offeringId: true } } },
      });
      const keep =
        args.earnedFrom === CE_EARNED_ADMIN
          ? adminAdded.filter((c) => c.sessionId === null)
          : adminAdded.filter((c) => c.session?.offeringId === args.earnedFrom);
      const drop = adminAdded.filter((c) => !keep.includes(c)).map((c) => c.id);
      if (drop.length > 0) await tx.cECredit.deleteMany({ where: { id: { in: drop } } });
      for (const id of drop)
        await emit(tx, {
          type: "education.cecredit.revoked",
          entityId: id,
          actor,
          data: { userId: args.userId },
          auditTargetId: args.userId,
          request: args.request,
        });

      const grant = (data: { sessionId?: string; reason: string }) =>
        tx.cECredit
          .create({
            data: { userId: args.userId, termId: args.termId, grantedById: args.actorId, ...data },
            select: { id: true },
          })
          .then((credit) =>
            emit(tx, {
              type: "education.cecredit.granted",
              entityId: credit.id,
              actor,
              data: { userId: args.userId, termId: args.termId },
              auditTargetId: args.userId,
              request: args.request,
              auditMetadata: { reason: data.reason },
            }),
          );
      if (args.earnedFrom === CE_EARNED_ADMIN && keep.length === 0) {
        await grant({ reason: note ?? "Granted by admin" });
      } else if (
        pickedOffering &&
        !row.attended.some((a) => a.offeringId === pickedOffering.offeringId)
      ) {
        await grant({ sessionId: pickedOffering.firstSessionId, reason: note ?? "Added by admin" });
      }
    }

    const completion = args.completion === "auto" ? null : args.completion;
    if (completion === null && note === null) {
      await tx.cETermOverride.deleteMany({ where: { userId: args.userId, termId: args.termId } });
    } else {
      await tx.cETermOverride.upsert({
        where: { userId_termId: { userId: args.userId, termId: args.termId } },
        create: { userId: args.userId, termId: args.termId, completion, note, setById: args.actorId },
        update: { completion, note, setById: args.actorId },
      });
    }
  });

  await logAuditEvent({
    action: "education.cecredit.edit",
    userId: args.actorId,
    targetId: args.userId,
    metadata: { termId: args.termId, earnedFrom: args.earnedFrom, completion: args.completion, note },
  });
  return { ok: true };
}

const NEXT_STEP: Record<"credit_due" | "reflection_due", string> = {
  credit_due: "Attend a workshop or miniseries session, then write a short reflection.",
  reflection_due: "Write a short reflection on the session you attended.",
};

/**
 * Nudge every member still missing a step for the term, telling each one the
 * step. Members Core marked not complete are left to Core. Core-gated at the route.
 */
export async function remindNonCompliant(args: {
  termId: string;
  actorId: string;
}): Promise<{ reminded: number; needSession: number; needReflection: number }> {
  const [rows, term] = await Promise.all([
    complianceForTerm(args.termId),
    prisma.term.findUnique({ where: { id: args.termId }, select: { code: true } }),
  ]);
  const targets = rows.filter(
    (r): r is CeStatusRow & { state: "credit_due" | "reflection_due" } =>
      r.state === "credit_due" || r.state === "reflection_due",
  );
  const needSession = targets.filter((t) => t.state === "credit_due").length;
  const needReflection = targets.length - needSession;
  if (targets.length === 0) return { reminded: 0, needSession, needReflection };
  await sendCeReminders(targets, { termId: args.termId, termCode: term?.code ?? "this term", actorId: args.actorId });
  return { reminded: targets.length, needSession, needReflection };
}

/** Remind one member of their next step. False when they have none left, are exempt, or were marked not complete by Core. */
export async function remindMemberCe(args: {
  userId: string;
  term: { id: string; code: string };
  actorId: string;
}): Promise<boolean> {
  const row = await myCeStatus(args.userId, args.term.id);
  if (row?.state !== "credit_due" && row?.state !== "reflection_due") return false;
  await sendCeReminders([{ userId: args.userId, state: row.state }], {
    termId: args.term.id,
    termCode: args.term.code,
    actorId: args.actorId,
  });
  return true;
}

function sendCeReminders(
  targets: { userId: string; state: keyof typeof NEXT_STEP }[],
  { termId, termCode, actorId }: { termId: string; termCode: string; actorId: string },
) {
  return notify({
    eventType: "education.ce_reminder",
    createdByUserId: actorId,
    message: { vars: { itemTitle: termCode } },
    recipients: targets.map((t) => ({
      userId: t.userId,
      link: `/education/ce-credit?term=${termId}`,
      vars: { itemDetail: NEXT_STEP[t.state] },
    })),
  });
}
