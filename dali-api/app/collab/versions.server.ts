import type { Server as HocuspocusServer } from "@hocuspocus/server";
import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { emit, memberActor, SYSTEM, withEvents, withEventsTx, type ActorInput, type EventTx } from "~/lib/events/emit.server";
import { restoreVersion } from "./persistence";

const PAGE_BODY_ROOM = /^doc:([^:]+):body$/;

async function isPersonalRoom(name: string): Promise<boolean> {
  const pageId = PAGE_BODY_ROOM.exec(name)?.[1];
  if (!pageId) return false;
  const page = await prisma.page.findUnique({ where: { id: pageId }, select: { workspaceType: true } });
  return page?.workspaceType === "Member";
}

export async function nameCollabVersion(
  args: { versionId: string; documentName: string; label: string | null; actor?: ActorInput; request?: Request },
  tx?: EventTx,
): Promise<void> {
  const personal = await isPersonalRoom(args.documentName);
  await withEventsTx(tx, async (db) => {
    const before = await db.collabDocumentVersion.findUnique({
      where: { id: args.versionId },
      select: { label: true },
    });
    await db.collabDocumentVersion.update({ where: { id: args.versionId }, data: { label: args.label } });
    if (personal || !before || before.label === args.label) return;
    await emit(db, {
      type: "document.version_named",
      entityId: args.versionId,
      actor: args.actor ?? SYSTEM,
      data: { documentName: args.documentName, labeled: args.label !== null },
      request: args.request,
    });
  });
}

export async function restoreCollabVersion(args: {
  server: HocuspocusServer;
  documentName: string;
  versionId: string;
  actorId: string;
  request?: Request;
}): Promise<void> {
  const personal = await isPersonalRoom(args.documentName);
  await restoreVersion(args.server, args.documentName, args.versionId, args.actorId);
  if (personal) {
    await logAuditEvent({
      action: "note.version.restore",
      userId: args.actorId,
      targetId: PAGE_BODY_ROOM.exec(args.documentName)![1],
      metadata: { versionId: args.versionId },
      request: args.request,
    });
    return;
  }
  try {
    await withEvents(async (db) => {
      await emit(db, {
        type: "document.version_restored",
        entityId: args.versionId,
        actor: memberActor(args.actorId),
        data: { documentName: args.documentName },
        request: args.request,
      });
    });
  } catch (err) {
    console.error(`[collab] version ${args.versionId} restored but its event was not recorded:`, err);
  }
}
