import { prisma } from "~/lib/db.server";
import { resourcesRoomName } from "~/collab/roomName";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type Ctx = { actorId: string; request?: Request };

export async function createResourcesPage(
  args: Ctx & { domainId: string | null; title?: string; description?: string; coverUrl?: string },
  tx?: EventTx,
): Promise<{ id: string }> {
  return withEventsTx(tx, async (db) => {
    const page = await db.resourcesPage.create({
      data: {
        createdById: args.actorId,
        domainId: args.domainId,
        ...(args.title ? { title: args.title } : null),
        ...(args.description ? { description: args.description } : null),
        ...(args.coverUrl ? { coverUrl: args.coverUrl } : null),
      },
      select: { id: true },
    });
    await emit(db, {
      type: "resources_page.created",
      entityId: page.id,
      actor: memberActor(args.actorId),
      data: { domainId: args.domainId },
      request: args.request,
    });
    return page;
  });
}

export async function updateResourcesPageBanner(
  args: Ctx & { pageId: string; title: string; description: string | null; coverUrl: string | null; domainId?: string | null },
  tx?: EventTx,
): Promise<void> {
  const moving = args.domainId !== undefined;
  await withEventsTx(tx, async (db) => {
    await db.resourcesPage.update({
      where: { id: args.pageId },
      data: { title: args.title, description: args.description, coverUrl: args.coverUrl, ...(moving ? { domainId: args.domainId } : null) },
    });
    await emit(db, {
      type: "resources_page.updated",
      entityId: args.pageId,
      actor: memberActor(args.actorId),
      data: { fields: ["title", "description", "coverUrl", ...(moving ? ["domainId"] : [])] },
      request: args.request,
    });
  });
}

export async function setResourcesPagePublished(
  args: Ctx & { pageId: string; published: boolean },
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    const before = await db.resourcesPage.findUnique({ where: { id: args.pageId }, select: { publishedAt: true } });
    await db.resourcesPage.update({
      where: { id: args.pageId },
      data: { publishedAt: args.published ? new Date() : null },
    });
    if ((before?.publishedAt !== null) === args.published) return;
    if (args.published) {
      await emit(db, {
        type: "resources_page.published",
        entityId: args.pageId,
        actor: memberActor(args.actorId),
        data: {},
        request: args.request,
      });
    } else {
      await emit(db, {
        type: "resources_page.unpublished",
        entityId: args.pageId,
        actor: memberActor(args.actorId),
        data: {},
        request: args.request,
      });
    }
  });
}

export async function deleteResourcesPage(args: Ctx & { pageId: string }, tx?: EventTx): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.collabDocument.deleteMany({ where: { name: resourcesRoomName(args.pageId) } });
    await db.resourcesPage.delete({ where: { id: args.pageId } });
    await emit(db, {
      type: "resources_page.deleted",
      entityId: args.pageId,
      actor: memberActor(args.actorId),
      data: {},
      request: args.request,
    });
  });
}
