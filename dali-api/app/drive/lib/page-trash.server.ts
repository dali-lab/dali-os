import { prisma } from "~/lib/db.server";
import { MAX_PAGE_DEPTH, collectSubtree } from "~/lib/pages.server";
import { pageDocName } from "~/collab/roomName";
import { emit, memberActor, SYSTEM, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import type { Prisma } from "~/generated/prisma/client";
import { isRoot, ROOT_DELETE_ERROR } from "~/drive/lib/drive-roots";
import { previewImageKey } from "~/lib/preview-image/preview-key";
import { deleteObject } from "~/lib/s3.server";
import { purgeFile } from "~/drive/lib/file-lifecycle.server";

type Meta = Record<string, Prisma.InputJsonValue>;
type Via = "mcp";

type Common = { pageId: string; actorId: string | null; request?: Request; via?: Via; auditMetadata?: Meta };

const actorOf = (id: string | null) => (id ? memberActor(id) : SYSTEM);
const viaMeta = (via?: Via): Meta => (via ? { via } : {});

export async function trashPage(
  args: Common & { data?: Prisma.PageUpdateManyMutationInput; subtree?: boolean; notebook?: boolean; files?: boolean },
  tx?: EventTx,
): Promise<{ archivedDescendants: number; archivedFiles: number }> {
  const page = await prisma.page.findUnique({
    where: { id: args.pageId },
    select: { kind: true, workspaceType: true, workspaceId: true },
  });
  if (!page) return { archivedDescendants: 0, archivedFiles: 0 };
  const ids = args.subtree === false ? [] : (await collectSubtree(args.pageId)).ids;
  const at = new Date();
  const data = { ...args.data, archivedAt: at };
  return withEventsTx(tx, async (db) => {
    const root = await db.page.updateMany({ where: { id: args.pageId, archivedAt: null }, data });
    if (root.count === 0) return { archivedDescendants: 0, archivedFiles: 0 };
    if (ids.length > 0) {
      await db.page.updateMany({ where: { id: { in: ids }, archivedAt: null }, data });
    }
    const files = args.files
      ? await db.projectFile.updateMany({
          where: { folderPageId: { in: [args.pageId, ...ids] }, archivedAt: null },
          data: { archivedAt: at },
        })
      : { count: 0 };
    const trashed = {
      actor: actorOf(args.actorId),
      data: {
        pageKind: page.kind,
        workspaceType: page.workspaceType,
        workspaceId: page.workspaceId,
        descendants: ids.length,
      },
      request: args.request,
      auditMetadata: { soft: true, ...viaMeta(args.via), ...args.auditMetadata },
    };
    if (args.notebook) await emit(db, { type: "notebook.trashed", entityId: args.pageId, ...trashed });
    else await emit(db, { type: "document.trashed", entityId: args.pageId, ...trashed });
    return { archivedDescendants: ids.length, archivedFiles: files.count };
  });
}

async function trashedSubtreeIds(rootId: string): Promise<string[]> {
  const root = await prisma.page.findUnique({ where: { id: rootId }, select: { archivedAt: true } });
  const at = root?.archivedAt;
  if (!at) return [];
  const all: string[] = [];
  let frontier = [rootId];
  for (let depth = 0; depth < MAX_PAGE_DEPTH && frontier.length > 0; depth++) {
    const children = await prisma.page.findMany({
      where: { parentPageId: { in: frontier }, archivedAt: at },
      select: { id: true },
    });
    frontier = children.map((c) => c.id);
    all.push(...frontier);
  }
  return all;
}

// Pages trashed with the root share its archivedAt; ones trashed on their own earlier stay in the trash.
export async function restorePageSubtree(
  args: Common & { subtree?: boolean; rehome?: boolean },
  tx?: EventTx,
): Promise<void> {
  const [page, descendants] = await Promise.all([
    prisma.page.findUnique({
      where: { id: args.pageId },
      select: { title: true, workspaceType: true, archivedAt: true },
    }),
    args.subtree === false ? Promise.resolve([] as string[]) : trashedSubtreeIds(args.pageId),
  ]);
  await withEventsTx(tx, async (db) => {
    await db.page.update({
      where: { id: args.pageId },
      data: { archivedAt: null, ...(args.rehome ? { parentPageId: null } : {}) },
    });
    if (descendants.length > 0) {
      await db.page.updateMany({ where: { id: { in: descendants } }, data: { archivedAt: null } });
    }
    if (page?.archivedAt && args.subtree !== false) {
      await db.projectFile.updateMany({
        where: { folderPageId: { in: [args.pageId, ...descendants] }, archivedAt: page.archivedAt },
        data: { archivedAt: null },
      });
    }
    await emit(db, {
      type: "document.restored",
      entityId: args.pageId,
      actor: actorOf(args.actorId),
      data: { descendants: descendants.length },
      request: args.request,
      auditMetadata: {
        type: "doc",
        ...(page?.title && page.workspaceType !== "Member" ? { title: page.title } : {}),
        ...viaMeta(args.via),
        ...args.auditMetadata,
      },
    });
  });
}

export async function purgePage(args: Common & { personalNote?: boolean }, tx?: EventTx): Promise<void> {
  const page = await prisma.page.findUnique({
    where: { id: args.pageId },
    select: { kind: true, title: true, workspaceType: true, workspaceId: true },
  });
  if (!page) return;
  await withEventsTx(tx, async (db) => {
    await db.collabDocument.deleteMany({ where: { name: pageDocName(args.pageId) } });
    await db.page.delete({ where: { id: args.pageId } });
    if (args.personalNote) {
      await emit(db, {
        type: "note.purged",
        entityId: args.pageId,
        actor: actorOf(args.actorId),
        data: {},
        request: args.request,
      });
      return;
    }
    await emit(db, {
      type: "document.purged",
      entityId: args.pageId,
      actor: actorOf(args.actorId),
      data: { pageKind: page.kind, workspaceType: page.workspaceType, workspaceId: page.workspaceId },
      request: args.request,
      auditMetadata: {
        type: "doc",
        ...(page.title && page.workspaceType !== "Member" ? { title: page.title } : {}),
        ...viaMeta(args.via),
        ...args.auditMetadata,
      },
    });
  });
  await deleteObject(previewImageKey("document", args.pageId)).catch(() =>
    console.error("document purge: stored link preview was not deleted", args.pageId),
  );
}

export type PurgeSubtreeResult = { ok: true; pages: number; files: number } | { ok: false; status: number; error: string };

const refuse = (status: number, error: string): PurgeSubtreeResult => ({ ok: false, status, error });

/**
 * Deletes a trashed page for good with everything under it: its files, then its
 * pages deepest first, so no child is ever left re-homed to the top. Refuses
 * when anything inside is still live, is a form (a form's deletion checks its
 * bindings), or is a Drive root.
 */
export async function purgePageSubtree(args: Common & { personalNote?: boolean }): Promise<PurgeSubtreeResult> {
  const root = await prisma.page.findUnique({ where: { id: args.pageId }, select: { folderType: true } });
  if (!root) return { ok: true, pages: 0, files: 0 };
  if (isRoot(root)) return refuse(400, ROOT_DELETE_ERROR);
  const { ids } = await collectSubtree(args.pageId, { includeArchived: true });
  const folderIds = [args.pageId, ...ids];
  const [below, files] = await Promise.all([
    ids.length
      ? prisma.page.findMany({ where: { id: { in: ids } }, select: { kind: true, folderType: true, archivedAt: true } })
      : Promise.resolve([] as Array<{ kind: string; folderType: string | null; archivedAt: Date | null }>),
    prisma.projectFile.findMany({ where: { folderPageId: { in: folderIds } }, select: { id: true, archivedAt: true } }),
  ]);
  if (below.some((p) => p.archivedAt === null) || files.some((f) => f.archivedAt === null)) {
    return refuse(409, "This folder still holds items that are not in the trash. Move or delete those first.");
  }
  if (below.some((p) => p.kind === "Form")) return refuse(409, "This folder holds a form. Delete the form first.");
  if (below.some((p) => isRoot(p))) return refuse(400, ROOT_DELETE_ERROR);
  for (const file of files) await purgeFile({ fileId: file.id, actorId: args.actorId, request: args.request, via: args.via });
  for (const id of [...ids].reverse()) await purgePage({ ...args, pageId: id });
  await purgePage(args);
  return { ok: true, pages: folderIds.length, files: files.length };
}
