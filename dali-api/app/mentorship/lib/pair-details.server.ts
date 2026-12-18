import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { createLabMeetingPage } from "~/lib/pages.server";
import { isUniqueViolation } from "~/lib/prisma-errors";
import { oneOnOneFrom, type OneOnOne } from "./one-on-one";

export type PairPeople = { mentorId: string; menteeId: string; termId: string };

export type PairGoal = { id: string; text: string; doneAt: string | null };

export type PairDetailsView = {
  oneOnOne: OneOnOne | null;
  goals: PairGoal[];
  sharedPageId: string | null;
};

const key = (p: PairPeople) => ({
  mentorUserId_menteeUserId_termId: { mentorUserId: p.mentorId, menteeUserId: p.menteeId, termId: p.termId },
});

export async function ensurePairDetails(p: PairPeople): Promise<{ id: string; sharedPageId: string | null }> {
  const select = { id: true, sharedPageId: true } as const;
  try {
    return await prisma.mentorshipPairDetails.upsert({
      where: key(p),
      update: {},
      create: { mentorUserId: p.mentorId, menteeUserId: p.menteeId, termId: p.termId },
      select,
    });
  } catch (err) {
    // Mentor and mentee opening a new pairing at once both try the create.
    if (!isUniqueViolation(err)) throw err;
    return prisma.mentorshipPairDetails.findUniqueOrThrow({ where: key(p), select });
  }
}

/** Only the two people in the pairing may read or change its goals and notepad. */
export async function pairForParticipant(pairId: string, userId: string): Promise<PairPeople | null> {
  const pair = await prisma.mentorshipPair.findUnique({
    where: { id: pairId },
    select: { mentorUserId: true, menteeUserId: true, termId: true },
  });
  if (!pair || (pair.mentorUserId !== userId && pair.menteeUserId !== userId)) return null;
  return { mentorId: pair.mentorUserId, menteeId: pair.menteeUserId, termId: pair.termId };
}

export async function loadPairDetails(pairs: PairPeople[]): Promise<Map<string, PairDetailsView>> {
  if (pairs.length === 0) return new Map();
  const rows = await prisma.mentorshipPairDetails.findMany({
    where: {
      OR: pairs.map((p) => ({ mentorUserId: p.mentorId, menteeUserId: p.menteeId, termId: p.termId })),
    },
    select: {
      mentorUserId: true,
      menteeUserId: true,
      termId: true,
      oneOnOneWeekday: true,
      oneOnOneMinute: true,
      oneOnOneTimeZone: true,
      sharedPageId: true,
      goals: { orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, text: true, doneAt: true } },
    },
  });
  return new Map(
    rows.map((r) => [
      detailsKey({ mentorId: r.mentorUserId, menteeId: r.menteeUserId, termId: r.termId }),
      {
        oneOnOne: oneOnOneFrom(r),
        sharedPageId: r.sharedPageId,
        goals: r.goals.map((g) => ({ id: g.id, text: g.text, doneAt: g.doneAt?.toISOString() ?? null })),
      },
    ]),
  );
}

export function detailsKey(p: PairPeople): string {
  return `${p.mentorId}:${p.menteeId}:${p.termId}`;
}

export async function setOneOnOne(p: PairPeople, slot: OneOnOne | null): Promise<void> {
  const details = await ensurePairDetails(p);
  await prisma.mentorshipPairDetails.update({
    where: { id: details.id },
    data: {
      oneOnOneWeekday: slot?.weekday ?? null,
      oneOnOneMinute: slot?.minute ?? null,
      oneOnOneTimeZone: slot?.timeZone ?? null,
    },
  });
}

export async function addGoal(p: PairPeople, text: string, actorId: string): Promise<{ id: string }> {
  const details = await ensurePairDetails(p);
  const last = await prisma.mentorshipGoal.findFirst({
    where: { detailsId: details.id },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  return prisma.mentorshipGoal.create({
    data: { detailsId: details.id, text, createdById: actorId, position: (last?.position ?? -1) + 1 },
    select: { id: true },
  });
}

async function goalInPair(p: PairPeople, goalId: string) {
  return prisma.mentorshipGoal.findFirst({
    where: {
      id: goalId,
      details: { mentorUserId: p.mentorId, menteeUserId: p.menteeId, termId: p.termId },
    },
    select: { id: true },
  });
}

export async function setGoalDone(p: PairPeople, goalId: string, done: boolean): Promise<boolean> {
  if (!(await goalInPair(p, goalId))) return false;
  await prisma.mentorshipGoal.update({ where: { id: goalId }, data: { doneAt: done ? new Date() : null } });
  return true;
}

export async function deleteGoal(p: PairPeople, goalId: string): Promise<boolean> {
  if (!(await goalInPair(p, goalId))) return false;
  await prisma.mentorshipGoal.delete({ where: { id: goalId } });
  return true;
}

/** The pair's shared notepad: a restricted page both people can edit. */
export async function ensureSharedNotepad(p: PairPeople, actorId: string): Promise<{ pageId: string }> {
  const details = await ensurePairDetails(p);
  if (details.sharedPageId) {
    const live = await prisma.page.findUnique({ where: { id: details.sharedPageId }, select: { archivedAt: true } });
    if (live && live.archivedAt === null) return { pageId: details.sharedPageId };
  }
  const [mentor, mentee, term] = await Promise.all([
    prisma.user.findUnique({ where: { id: p.mentorId }, select: { firstName: true, lastName: true } }),
    prisma.user.findUnique({ where: { id: p.menteeId }, select: { firstName: true, lastName: true } }),
    prisma.term.findUnique({ where: { id: p.termId }, select: { code: true } }),
  ]);
  const page = await createLabMeetingPage({
    title: `${(mentee && fullName(mentee)) || "Mentee"} and ${(mentor && fullName(mentor)) || "mentor"} notes (${term?.code ?? "?"})`,
    createdById: actorId,
    restricted: true,
  });
  await prisma.pageShare.createMany({
    data: [p.mentorId, p.menteeId].map((principalId) => ({
      pageId: page.id,
      principalType: "User" as const,
      principalId,
      permission: "Edit" as const,
      createdById: actorId,
    })),
    skipDuplicates: true,
  });
  const claim = await prisma.mentorshipPairDetails.updateMany({
    where: { id: details.id, OR: [{ sharedPageId: null }, { sharedPageId: details.sharedPageId }] },
    data: { sharedPageId: page.id },
  });
  if (claim.count === 0) {
    await prisma.page.delete({ where: { id: page.id } });
    const winner = await prisma.mentorshipPairDetails.findUniqueOrThrow({ where: { id: details.id }, select: { sharedPageId: true } });
    return { pageId: winner.sharedPageId! };
  }
  return { pageId: page.id };
}
