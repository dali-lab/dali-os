import type { Prisma } from "~/generated/prisma/client";
import { emit, withEventsTx, type ActorInput, type EventTx } from "~/lib/events/emit.server";

export async function createPage(
  args: { data: Prisma.PageUncheckedCreateInput; actor: ActorInput; request?: Request },
  tx?: EventTx,
): Promise<{ id: string }> {
  const { data } = args;
  return withEventsTx(tx, async (db) => {
    const page = await db.page.create({ data, select: { id: true } });
    await emit(db, {
      type: "document.created",
      entityId: page.id,
      actor: args.actor,
      data: {
        pageKind: data.kind ?? "FreeForm",
        workspaceType: data.workspaceType ?? "Lab",
        workspaceId: data.workspaceId ?? null,
        parentPageId: data.parentPageId ?? null,
      },
      request: args.request,
    });
    return page;
  });
}
