import type { WorkspaceType } from "~/generated/prisma/client";
import { emit, memberActor, SYSTEM, type EventTx } from "~/lib/events/emit.server";

type Placement = { workspaceType: WorkspaceType; workspaceId: string | null; parentPageId: string | null };

export async function emitPageMoved(
  db: EventTx,
  args: { pageId: string; actorId: string | null; from: Placement; to: Placement; descendants?: number; files?: number; request?: Request },
): Promise<void> {
  await emit(db, {
    type: "document.moved",
    entityId: args.pageId,
    actor: args.actorId ? memberActor(args.actorId) : SYSTEM,
    data: {
      fromWorkspaceType: args.from.workspaceType,
      fromWorkspaceId: args.from.workspaceId,
      toWorkspaceType: args.to.workspaceType,
      toWorkspaceId: args.to.workspaceId,
      fromParentPageId: args.from.parentPageId,
      toParentPageId: args.to.parentPageId,
      descendants: args.descendants ?? 0,
      files: args.files ?? 0,
    },
    request: args.request,
  });
}
