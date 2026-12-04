import type { MeetingType, Prisma } from "~/generated/prisma/client";
import { logAuditEvent } from "~/lib/audit";
import { emit, memberActor, SYSTEM, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { DOCUMENT_FIELDS } from "~/lib/events/areas/drive";

type PageDetails = { id: string; title: string; iconEmoji: string | null; parentPageId: string | null };

type Common = { pageId: string; actorId: string | null; request?: Request };

const actorOf = (id: string | null) => (id ? memberActor(id) : SYSTEM);

export async function updatePage(
  args: Common & { data: Prisma.PageUncheckedUpdateInput },
  tx?: EventTx,
): Promise<PageDetails> {
  const fields = DOCUMENT_FIELDS.filter((f) => f in args.data);
  return withEventsTx(tx, async (db) => {
    const updated = await db.page.update({
      where: { id: args.pageId },
      data: args.data,
    });
    if (fields.length === 0) return updated;
    await emit(db, {
      type: "document.updated",
      entityId: args.pageId,
      actor: actorOf(args.actorId),
      data: { fields },
      request: args.request,
    });
    return updated;
  });
}

export type VisibilityField = "partnerVisible" | "publicVisible" | "profileVisible";

const VISIBILITY_AUDIT = {
  partnerVisible: "page.partner-visibility",
  publicVisible: "page.public-visibility",
  profileVisible: "note.visibility",
} as const;

export async function setPageVisibility(
  args: Common & { field: VisibilityField; value: boolean; auditMetadata?: Record<string, Prisma.InputJsonValue> },
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.page.update({ where: { id: args.pageId }, data: { [args.field]: args.value } });
    await emit(db, {
      type: "document.visibility_changed",
      entityId: args.pageId,
      actor: actorOf(args.actorId),
      data: { field: args.field, value: args.value },
      request: args.request,
    });
  });
  if (args.actorId) {
    await logAuditEvent({
      action: VISIBILITY_AUDIT[args.field],
      userId: args.actorId,
      targetId: args.pageId,
      metadata: { [args.field]: args.value, ...args.auditMetadata },
      request: args.request,
    });
  }
}

export async function setDefaultMeetingNoteTemplate(
  args: Common & { meetingType: MeetingType },
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    const others = await db.page.findMany({
      where: { defaultMeetingNoteFor: args.meetingType, id: { not: args.pageId } },
      select: { id: true },
    });
    for (const other of others) {
      await updatePage({ pageId: other.id, data: { defaultMeetingNoteFor: null }, actorId: args.actorId, request: args.request }, db);
    }
    await updatePage({ pageId: args.pageId, data: { defaultMeetingNoteFor: args.meetingType }, actorId: args.actorId, request: args.request }, db);
  });
}
