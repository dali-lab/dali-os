import { prisma } from "~/lib/db.server";
import { emit, memberActor, SYSTEM, withEvents } from "~/lib/events/emit.server";
import { sendAnnouncement, type AnnouncementInput, type AnnouncementResult } from "~/lib/announcements.server";

type Actor = { userId: string; request?: Request };

function rowData(input: AnnouncementInput) {
  return {
    createdByUserId: input.createdByUserId,
    title: input.title,
    body: input.body ?? null,
    bodyHtml: input.bodyHtml ?? null,
    link: input.link ?? null,
    kind: input.kind ?? "General",
    isTodo: input.isTodo ?? false,
    dueAt: input.dueAt ?? null,
    formId: input.formId ?? null,
    ccDartmouth: input.ccDartmouth ?? false,
    allMembers: input.allMembers,
    groupIds: input.groupIds,
    userIds: input.userIds,
  };
}

function audience(input: AnnouncementInput) {
  return { allMembers: input.allMembers, groupCount: input.groupIds.length, userCount: input.userIds.length };
}

export async function scheduleAnnouncement(input: AnnouncementInput, sendAt: Date, actor: Actor) {
  return withEvents(async (tx) => {
    const row = await tx.scheduledAnnouncement.create({
      data: { ...rowData(input), sendAt },
      select: { id: true },
    });
    await emit(tx, {
      type: "announcement.scheduled",
      entityId: row.id,
      actor: memberActor(actor.userId),
      data: { kind: input.kind ?? "General", sendAt: sendAt.toISOString(), ...audience(input) },
      request: actor.request,
      auditMetadata: { title: input.title, isTodo: input.isTodo ?? false, formId: input.formId ?? null },
    });
    return row;
  });
}

export async function cancelScheduledAnnouncement(id: string, actor: Actor): Promise<boolean> {
  const pending = await prisma.scheduledAnnouncement.findUnique({
    where: { id },
    select: { title: true, sendAt: true },
  });
  return withEvents(async (tx) => {
    const { count } = await tx.scheduledAnnouncement.updateMany({
      where: { id, sentAt: null, canceledAt: null },
      data: { canceledAt: new Date() },
    });
    if (count === 0) return false;
    await emit(tx, {
      type: "announcement.cancelled",
      entityId: id,
      actor: memberActor(actor.userId),
      data: { sendAt: pending?.sendAt.toISOString() ?? null },
      request: actor.request,
      auditMetadata: { title: pending?.title ?? null },
    });
    return true;
  });
}

export async function recordAnnouncementSent(
  id: string,
  count: number,
  input: AnnouncementInput,
  actor: Actor | null,
) {
  await withEvents(async (tx) => {
    await tx.scheduledAnnouncement.update({ where: { id }, data: { sentCount: count, lastError: null } });
    await emit(tx, {
      type: "announcement.sent",
      entityId: id,
      actor: actor ? memberActor(actor.userId) : SYSTEM,
      data: { kind: input.kind ?? "General", recipients: count, ...audience(input) },
      request: actor?.request,
      auditMetadata: { title: input.title, isTodo: input.isTodo ?? false, formId: input.formId ?? null },
    });
  });
}

export async function sendAnnouncementNow(
  input: AnnouncementInput,
  actor: Actor,
): Promise<AnnouncementResult> {
  const now = new Date();
  const record = await prisma.scheduledAnnouncement.create({
    data: { ...rowData(input), sendAt: now, sentAt: now },
    select: { id: true },
  });
  const result = await sendAnnouncement({ ...input, announcementId: record.id });
  if (!result.ok) {
    await prisma.scheduledAnnouncement.delete({ where: { id: record.id } });
    return result;
  }
  await recordAnnouncementSent(record.id, result.count, input, actor);
  return result;
}
