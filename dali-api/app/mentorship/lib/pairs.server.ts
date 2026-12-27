import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type Actor = { actorId: string; request?: Request };

export async function upsertMentorshipPair(
  a: {
    menteeUserId: string;
    mentorUserId: string;
    projectId: string;
    termId: string;
    domainId: string;
  } & Actor,
  tx?: EventTx,
): Promise<{ id: string; created: boolean }> {
  const { menteeUserId, mentorUserId, projectId, termId, domainId, actorId, request } = a;
  const existing = await prisma.mentorshipPair.findMany({
    where: { menteeUserId, projectId, termId, domainId },
    select: { id: true, mentorUserId: true },
  });
  return withEventsTx(tx, async (db) => {
    if (existing.length > 0) {
      const [keep, ...extra] = existing;
      if (extra.length > 0) {
        await db.mentorshipPair.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
      }
      const updated = await db.mentorshipPair.update({
        where: { id: keep.id },
        data: { mentorUserId, manual: true },
        select: { id: true },
      });
      await emit(db, {
        type: "mentorship.pair.updated",
        entityId: updated.id,
        actor: memberActor(actorId),
        data: {
          menteeUserId,
          fromMentorUserId: keep.mentorUserId,
          toMentorUserId: mentorUserId,
          projectId,
          termId,
          domainId,
          collapsedExtras: extra.length,
        },
        request,
      });
      return { id: updated.id, created: false };
    }
    const created = await db.mentorshipPair.create({
      data: { menteeUserId, mentorUserId, projectId, termId, domainId, manual: true },
      select: { id: true },
    });
    await emit(db, {
      type: "mentorship.pair.created",
      entityId: created.id,
      actor: memberActor(actorId),
      data: { menteeUserId, mentorUserId, projectId, termId, domainId },
      request,
    });
    return { id: created.id, created: true };
  });
}

export async function reassignMentorshipPair(
  a: { id: string; mentorUserId: string } & Actor,
  tx?: EventTx,
): Promise<{ id: string; merged: boolean } | null> {
  const { id, mentorUserId, actorId, request } = a;
  const pair = await prisma.mentorshipPair.findUnique({
    where: { id },
    select: { menteeUserId: true, mentorUserId: true, projectId: true, termId: true, domainId: true },
  });
  if (!pair) return null;

  const existing = await prisma.mentorshipPair.findFirst({
    where: {
      menteeUserId: pair.menteeUserId,
      mentorUserId,
      projectId: pair.projectId,
      termId: pair.termId,
      domainId: pair.domainId,
    },
    select: { id: true },
  });
  return withEventsTx(tx, async (db) => {
    const mergeInto = existing && existing.id !== id ? existing.id : null;
    let targetId: string;
    if (mergeInto) {
      await db.mentorshipPair.delete({ where: { id } });
      targetId = mergeInto;
    } else {
      targetId = (
        await db.mentorshipPair.update({
          where: { id },
          data: { mentorUserId, manual: true },
          select: { id: true },
        })
      ).id;
    }
    await emit(db, {
      type: "mentorship.pair.updated",
      entityId: targetId,
      actor: memberActor(actorId),
      data: {
        menteeUserId: pair.menteeUserId,
        fromMentorUserId: pair.mentorUserId,
        toMentorUserId: mentorUserId,
        ...(mergeInto ? { mergedFromPairId: id } : {}),
      },
      request,
    });
    return { id: targetId, merged: mergeInto !== null };
  });
}

export async function deleteMentorshipPairs(
  a: { ids: string[] } & Actor,
  tx?: EventTx,
): Promise<{ deleted: number }> {
  return withEventsTx(tx, async (db) => {
    const result = await db.mentorshipPair.deleteMany({ where: { id: { in: a.ids } } });
    if (result.count > 0) {
      await emit(db, {
        type: "mentorship.pair.deleted",
        entityId: a.ids[0],
        actor: memberActor(a.actorId),
        data: { ids: a.ids, deleted: result.count },
        request: a.request,
      });
    }
    return { deleted: result.count };
  });
}
