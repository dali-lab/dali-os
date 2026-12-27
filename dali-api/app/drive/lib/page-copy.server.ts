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
import { canAddBeside, driveOf, resolveCopyDestination, sameDrive } from "~/drive/lib/copy-destination.server";
import { memberActor } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { isLabMember } from "~/lib/roles";
import { PAGE_ACCESS_SELECT, getPageAccess } from "~/lib/pageAccess.server";
import { ForbiddenError, HttpError, NotFoundError } from "~/lib/http-error";
import { ensureLiveDeck } from "~/lib/live-deck.server";
import { pageDocName, slidesRoomName, whiteboardRoomName } from "~/collab/roomName";
import type { LinkAccess, PageKind, SharePermission, WorkspaceType } from "~/generated/prisma/client";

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
  request?: Request;
}

export interface DuplicatePageResult {
  id: string;
  /** The copy landed in the caller's My Drive and the original isn't there. */
  inMyDrive: boolean;
}

type CopyPlace = {
  workspaceType: WorkspaceType;
  workspaceId: string | null;
  parentPageId: string | null;
  linkAccess: LinkAccess;
  linkPermission: SharePermission;
};

async function copyPlace(
  input: DuplicatePageInput,
  source: Omit<CopyPlace, "parentPageId"> & { parentPageId: string | null },
): Promise<CopyPlace> {
  const { workspaceTypeOverride, workspaceIdOverride, parentPageIdOverride, createdById, request } = input;
  if (workspaceTypeOverride === undefined && workspaceIdOverride === undefined && parentPageIdOverride === undefined) {
    // Never open a copy to more people than the original, which a restricted one filed among open ones would be.
    const linkAccess = source.linkAccess === "Restricted" ? "Restricted" : "Inherit";
    const { workspaceType, workspaceId, parentPageId } = source;
    if (await canAddBeside(createdById, { workspaceType, workspaceId, parentPageId }, request)) {
      return { workspaceType, workspaceId, parentPageId, linkAccess, linkPermission: "View" };
    }
    if (!(await isLabMember(createdById, request))) throw new ForbiddenError("You can't add to the place this is in");
    return { workspaceType: "Member", workspaceId: createdById, parentPageId: null, linkAccess, linkPermission: "View" };
  }
  const drive = {
    workspaceType: workspaceTypeOverride ?? source.workspaceType,
    workspaceId: workspaceIdOverride !== undefined ? workspaceIdOverride : source.workspaceId,
  };
  const folderId = parentPageIdOverride !== undefined ? parentPageIdOverride : source.parentPageId;
  const resolved = await resolveCopyDestination(createdById, { folderId, drive }, request);
  if (!resolved.ok) throw new HttpError(resolved.status, resolved.error);
  return { ...resolved.dest, parentPageId: resolved.folderId, linkAccess: "Inherit", linkPermission: "View" };
}

/**
 * Duplicate a FreeForm Page: copy the Page row (title → "<title> (copy)" or
 * titleOverride) and byte-copy the CollabDocument state under the new page's
 * room name. Non-FreeForm pages are rejected — they have no collab body.
 *
 * The caller must be able to view the source. With no place named, a member who
 * can't add beside it gets the copy in their My Drive.
 */
export async function duplicatePage(
  input: DuplicatePageInput,
): Promise<DuplicatePageResult> {
  const { request } = input;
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
    throw new NotFoundError("Page not found");
  }
  if (!(await getPageAccess(input.createdById, source, request)).canView) {
    throw new NotFoundError("Page not found");
  }

  const place = await copyPlace(input, source);

  // Determine position: append after current siblings.
  const last = await prisma.page.findFirst({
    where: {
      workspaceType: place.workspaceType,
      workspaceId: place.workspaceId,
      parentPageId: place.parentPageId,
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
      ...place,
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
    request,
  });

  await copyPageContent(source, newPage.id, input.createdById);

  const inMyDrive = place.workspaceType === "Member" && place.workspaceId === input.createdById && !sameDrive(driveOf(place), driveOf(source));
  return { id: newPage.id, inMyDrive };
}
