import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export async function setPagePinned(
  args: {
    pageId: string;
    pinned: boolean;
    actorId: string;
    workspaceType: string;
    workspaceId: string | null;
    request?: Request;
  },
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.page.update({ where: { id: args.pageId }, data: { pinnedAt: args.pinned ? new Date() : null } });
    await emit(db, {
      type: "document.pin_changed",
      entityId: args.pageId,
      actor: memberActor(args.actorId),
      data: { pinned: args.pinned },
      auditMetadata: { workspaceType: args.workspaceType, projectId: args.workspaceId },
      request: args.request,
    });
  });
}
