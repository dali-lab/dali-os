// Server-side helper for duplicating a FreeForm Page and its collaborative
// document body. Used by both "Duplicate page" and "Start from template".
//
// Y.Doc content copy mechanics:
//   The collab body lives in `CollabDocument.state` (a Uint8Array Y-update blob
//   keyed by the room name `doc:{pageId}:body`). A byte copy under a new room
//   name is correct and cheap — Y.encodeStateAsUpdate produces a single update
//   that encodes the full document, so copying it verbatim to the new room gives
//   the new page the exact same initial state. Hocuspocus will load it on first
//   connection. No structural CRDT invariants are violated by the copy because
//   each Y.Doc is independent (no cross-doc references in the state blob).
//
// What is NOT copied: DocComment rows (Notion behaviour — copies start clean).

import { createPage } from "~/drive/lib/page-create.server";
import { memberActor } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { PAGE_ACCESS_SELECT, getPageAccess } from "~/lib/pageAccess.server";
import { ensureLiveDeck } from "~/lib/live-deck.server";
import { pageDocName, slidesRoomName, whiteboardRoomName } from "~/collab/roomName";
import type { WorkspaceType, PageKind } from "~/generated/prisma/client";

/**
 * Byte-copy `sourcePageId`'s collab body into `destPageId`'s room. Shared by
 * duplicatePage (brand-new destination page) and template seeding
 * (attachMeetingNote, into a note page just created) — both call this right
 * after creating destPageId, so there is never an existing body to overwrite.
 * A source with no CollabDocument yet (never opened) leaves the destination
 * empty, same as any brand-new page.
 */
export async function copyPageBody(sourcePageId: string, destPageId: string): Promise<void> {
  const srcDoc = await prisma.collabDocument.findUnique({
    where: { name: pageDocName(sourcePageId) },
    select: { state: true },
  });
  if (!srcDoc) return;
  await prisma.collabDocument.create({
    data: { name: pageDocName(destPageId), state: srcDoc.state },
  });
}

/** Copy a page's body (a document's text, a slide deck) into a page that was just created. Folders have none. */
export async function copyPageContent(source: { id: string; kind: PageKind | string }, destPageId: string, userId: string): Promise<void> {
  if (source.kind === "Slides") {
    const state = await prisma.collabDocument.findUnique({ where: { name: slidesRoomName(source.id) }, select: { state: true } });
    if (state) {
      await prisma.slideDeck.create({ data: { pageId: destPageId, lastEditedById: userId } });
      await prisma.collabDocument.create({ data: { name: slidesRoomName(destPageId), state: state.state } });
    } else {
      await ensureLiveDeck(destPageId, userId);
    }
  } else if (source.kind === "Whiteboard") {
    const canvas = await prisma.collabDocument.findUnique({ where: { name: whiteboardRoomName(source.id) }, select: { state: true } });
    if (canvas) await prisma.collabDocument.create({ data: { name: whiteboardRoomName(destPageId), state: canvas.state } });
  } else if (source.kind !== "Folder") {
    await copyPageBody(source.id, destPageId);
  }
}

export interface DuplicatePageInput {
  sourcePageId: string;
  createdById: string;
  // Override title (used when seeding from a template; omit to get "<title> (copy)").
  titleOverride?: string;
  // The new page inherits the source's workspace unless overridden.
  workspaceTypeOverride?: WorkspaceType;
  workspaceIdOverride?: string | null;
  parentPageIdOverride?: string | null;
}

export interface DuplicatePageResult {
  id: string;
}

/**
 * Duplicate a FreeForm Page: copy the Page row (title → "<title> (copy)" or
 * titleOverride) and byte-copy the CollabDocument state under the new page's
 * room name. Non-FreeForm pages are rejected — they have no collab body.
 *
 * Permission check: the caller must be able to view the source page and edit
 * the target workspace (the caller is creating a new page there).
 */
export async function duplicatePage(
  input: DuplicatePageInput,
): Promise<DuplicatePageResult> {
  const source = await prisma.page.findUnique({
    where: { id: input.sourcePageId },
    select: {
      ...PAGE_ACCESS_SELECT,
      title: true,
      kind: true,
      iconEmoji: true,
      coverImageUrl: true,
    },
  });
  if (!source || source.archivedAt !== null) {
    throw new Error("Page not found");
  }
  if (!(await getPageAccess(input.createdById, source)).canView) {
    throw new Error("Page not found");
  }

  const targetWorkspaceType = input.workspaceTypeOverride ?? source.workspaceType;
  const targetWorkspaceId =
    input.workspaceIdOverride !== undefined
      ? input.workspaceIdOverride
      : source.workspaceId;
  const targetParentPageId =
    input.parentPageIdOverride !== undefined
      ? input.parentPageIdOverride
      : source.parentPageId;

  // Verify the user can create pages in the target workspace.
  const access = await getPageAccess(input.createdById, {
    id: source.id,
    workspaceType: targetWorkspaceType,
    workspaceId: targetWorkspaceId,
    parentPageId: targetParentPageId,
    archivedAt: null,
  });
  if (!access.canEdit) {
    throw new Error("Permission denied");
  }

  // Determine position: append after current siblings.
  const last = await prisma.page.findFirst({
    where: {
      workspaceType: targetWorkspaceType,
      workspaceId: targetWorkspaceId,
      parentPageId: targetParentPageId,
    },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const position = last ? last.position + 1 : 0;

  const newTitle =
    input.titleOverride !== undefined
      ? input.titleOverride
      : `${source.title} (copy)`;

  // Create the new Page row.
  const newPage = await createPage({
    data: {
      workspaceType: targetWorkspaceType,
      workspaceId: targetWorkspaceId,
      parentPageId: targetParentPageId,
      title: newTitle,
      kind: source.kind as PageKind,
      iconEmoji: source.iconEmoji,
      coverImageUrl: source.coverImageUrl,
      position,
      createdById: input.createdById,
      // Never carry isTemplate forward — a duplicate is a real page.
      isTemplate: false,
    },
    actor: memberActor(input.createdById),
  });

  await copyPageContent(source, newPage.id, input.createdById);

  return { id: newPage.id };
}
