// Writes for personal notes: create, rename/icon, folders, visibility,
// sharing, lab-listing proposals and Core's decision on them.
//
// Every write except the Core review path goes through requireNoteOwner —
// sharing is read-only, so nobody but the owner ever mutates one of these.

import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { ensureLiveDeck } from "~/lib/live-deck.server";
import { pageDocName } from "~/collab/roomName";
import {
  addPageShare,
  listPageShares,
  removePageShare,
  SharePrincipalError,
  type ShareRow,
} from "~/lib/page-sharing.server";
import {
  NoteForbiddenError,
  NoteNotFoundError,
  requireNoteOwner,
} from "./personal-notes.server";
import { assertUniqueName } from "~/drive/lib/page-names.server";
import { pageDepth, MAX_PAGE_DEPTH, isAncestorOf } from "~/lib/pages.server";
import type { SharePrincipalType } from "~/generated/prisma/client";

// Validate that `parentPageId` is a Folder the owner controls, deep enough to
// still accept a child. Shared by createNote and the move path in updateNote.
async function requireOwnedParentFolder(
  ownerId: string,
  parentPageId: string,
): Promise<void> {
  const parent = await prisma.page.findUnique({
    where: { id: parentPageId },
    select: { workspaceType: true, workspaceId: true, kind: true },
  });
  if (!parent || parent.workspaceType !== "Member" || parent.workspaceId !== ownerId) {
    throw new NoteNotFoundError();
  }
  if (parent.kind !== "Folder") {
    throw new NoteForbiddenError("Notes can only nest inside a folder");
  }
  const depth = await pageDepth(parentPageId);
  if (depth < 0 || depth >= MAX_PAGE_DEPTH) {
    throw new NoteForbiddenError("That folder is too deeply nested");
  }
}

export async function createNote(
  ownerId: string,
  input: {
    title?: string;
    parentPageId?: string | null;
    isFolder?: boolean;
    kind?: "FreeForm" | "Folder" | "Whiteboard" | "Slides";
  },
): Promise<{ id: string }> {
  const parentPageId = input.parentPageId ?? null;
  if (parentPageId) {
    await requireOwnedParentFolder(ownerId, parentPageId);
  }

  const title = input.title?.trim() || (input.isFolder ? "Untitled folder" : "Untitled");
  const kind = input.kind ?? (input.isFolder ? "Folder" : "FreeForm");
  await assertUniqueName({ workspaceType: "Member", workspaceId: ownerId, parentPageId, kind, title });

  const last = await prisma.page.findFirst({
    where: { workspaceType: "Member", workspaceId: ownerId, parentPageId },
    orderBy: { position: "desc" },
    select: { position: true },
  });

  const page = await prisma.page.create({
    data: {
      workspaceType: "Member",
      workspaceId: ownerId,
      parentPageId,
      title,
      kind,
      position: last ? last.position + 1 : 0,
      createdById: ownerId,
    },
    select: { id: true },
  });
  if (kind === "Slides") await ensureLiveDeck(page.id, ownerId);
  return page;
}

export async function updateNote(
  pageId: string,
  ownerId: string,
  input: { title?: string; iconEmoji?: string | null; parentPageId?: string | null },
): Promise<void> {
  await requireNoteOwner(pageId, ownerId);
  const data: Record<string, unknown> = {};
  if (input.title !== undefined) {
    const title = input.title.trim();
    if (!title) throw new NoteForbiddenError("A note needs a title");
    data.title = title;
  }
  if (input.iconEmoji !== undefined) data.iconEmoji = input.iconEmoji || null;
  if (input.parentPageId !== undefined) {
    const parentPageId = input.parentPageId || null;
    if (parentPageId) {
      if (parentPageId === pageId) {
        throw new NoteForbiddenError("A note can't be moved into itself");
      }
      await requireOwnedParentFolder(ownerId, parentPageId);
      // Cycle guard: don't drop a folder inside its own subtree.
      if (await isAncestorOf(pageId, parentPageId)) {
        throw new NoteForbiddenError("A folder can't be moved into its own contents");
      }
    }
    data.parentPageId = parentPageId;
  }
  if (Object.keys(data).length === 0) return;
  if (data.title !== undefined || data.parentPageId !== undefined) {
    const current = await prisma.page.findUniqueOrThrow({
      where: { id: pageId },
      select: { kind: true, title: true, parentPageId: true },
    });
    await assertUniqueName({
      workspaceType: "Member",
      workspaceId: ownerId,
      parentPageId: data.parentPageId !== undefined ? (data.parentPageId as string | null) : current.parentPageId,
      kind: current.kind,
      title: (data.title as string | undefined) ?? current.title,
      excludeId: pageId,
    });
  }
  data.lastEditedById = ownerId;
  await prisma.page.update({ where: { id: pageId }, data });
}

/**
 * Public/private. Making a note private doesn't clear its share list — the two
 * are independent, and silently dropping shares would lose who the owner had
 * chosen. It only stops the note appearing on the profile.
 */
export async function setNoteVisibility(
  pageId: string,
  ownerId: string,
  isPublic: boolean,
): Promise<void> {
  await requireNoteOwner(pageId, ownerId);
  await prisma.page.update({
    where: { id: pageId },
    data: { profileVisible: isPublic },
  });
  await logAuditEvent({
    action: "note.visibility",
    userId: ownerId,
    targetId: pageId,
    metadata: { profileVisible: isPublic },
  });
}

export async function addNoteShare(
  pageId: string,
  ownerId: string,
  principalType: SharePrincipalType,
  principalId: string,
): Promise<{ ok: true; alreadyShared: boolean }> {
  await requireNoteOwner(pageId, ownerId);
  if (principalType === "User" && principalId === ownerId) {
    throw new NoteForbiddenError("You already have access to your own note");
  }
  try {
    return await addPageShare(pageId, ownerId, principalType, principalId);
  } catch (err) {
    if (err instanceof SharePrincipalError) {
      // "no longer exists" reads as a missing note to the caller's error
      // mapping; an archived group is a rejected choice, not a 404.
      throw err.message.includes("archived")
        ? new NoteForbiddenError(err.message)
        : new NoteNotFoundError();
    }
    throw err;
  }
}

export async function removeNoteShare(
  pageId: string,
  ownerId: string,
  shareId: string,
): Promise<void> {
  await requireNoteOwner(pageId, ownerId);
  await removePageShare(pageId, shareId, ownerId);
}

/** Who a note is currently shared with, resolved to display names. */
export async function listNoteShares(
  pageId: string,
  ownerId: string,
): Promise<ShareRow[]> {
  await requireNoteOwner(pageId, ownerId);
  return listPageShares(pageId);
}

/**
 * Ask Core to put this note on the lab-wide Documents hub. Only public notes
 * are eligible: the hub is readable by every lab member, so proposing a
 * private note would mean asking Core to widen its audience by proxy.
 */
export async function proposeLabListing(
  pageId: string,
  ownerId: string,
  note: string | null,
): Promise<void> {
  await requireNoteOwner(pageId, ownerId);
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: { profileVisible: true, labListing: true, kind: true },
  });
  if (!page) throw new NoteNotFoundError();
  if (page.kind === "Folder") {
    throw new NoteForbiddenError("Folders can't be listed — propose a note instead");
  }
  if (!page.profileVisible) {
    throw new NoteForbiddenError("Make the note public before proposing it for the lab");
  }
  if (page.labListing === "Listed") return;

  await prisma.page.update({
    where: { id: pageId },
    data: {
      labListing: "Proposed",
      labListingNote: note?.trim() || null,
      labListingReviewedById: null,
      labListingReviewedAt: null,
    },
  });
  await logAuditEvent({
    action: "note.lab-listing.propose",
    userId: ownerId,
    targetId: pageId,
    metadata: {},
  });
}

export async function withdrawLabListing(pageId: string, ownerId: string): Promise<void> {
  await requireNoteOwner(pageId, ownerId);
  await prisma.page.update({
    where: { id: pageId },
    data: { labListing: "None", labListingNote: null },
  });
}

/** Core's decision on a proposal. */
export async function reviewLabListing(
  pageId: string,
  reviewerId: string,
  decision: "Listed" | "Declined",
): Promise<void> {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: { workspaceType: true, labListing: true, profileVisible: true },
  });
  if (!page || page.workspaceType !== "Member") throw new NoteNotFoundError();
  if (page.labListing !== "Proposed") {
    throw new NoteForbiddenError("That note isn't awaiting review");
  }
  if (decision === "Listed" && !page.profileVisible) {
    // The owner could have flipped it private after proposing.
    throw new NoteForbiddenError("The note is no longer public, so it can't be listed");
  }
  await prisma.page.update({
    where: { id: pageId },
    data: {
      labListing: decision,
      labListingReviewedById: reviewerId,
      labListingReviewedAt: new Date(),
    },
  });
  await logAuditEvent({
    action: "note.lab-listing.review",
    userId: reviewerId,
    targetId: pageId,
    metadata: { decision },
  });
}

/** Archive (soft-delete) a note, and stop it being visible anywhere. */
export async function archiveNote(pageId: string, ownerId: string, at: Date = new Date()): Promise<void> {
  await requireNoteOwner(pageId, ownerId);
  const children = await prisma.page.count({ where: { parentPageId: pageId, archivedAt: null } });
  if (children > 0) {
    throw new NoteForbiddenError(
      `This folder still holds ${children} note(s) — move or archive them first`,
    );
  }
  await prisma.page.update({
    where: { id: pageId },
    data: {
      archivedAt: at,
      profileVisible: false,
      labListing: "None",
    },
  });
}

/** Permanently delete a note and its body. */
export async function deleteNote(pageId: string, ownerId: string): Promise<void> {
  await requireNoteOwner(pageId, ownerId);
  const children = await prisma.page.count({ where: { parentPageId: pageId } });
  if (children > 0) {
    throw new NoteForbiddenError(
      `This folder still holds ${children} note(s) — move or delete them first`,
    );
  }
  await prisma.$transaction(async (tx) => {
    await tx.collabDocument.deleteMany({ where: { name: pageDocName(pageId) } });
    await tx.page.delete({ where: { id: pageId } });
  });
  await logAuditEvent({
    action: "note.delete",
    userId: ownerId,
    targetId: pageId,
    metadata: {},
  });
}
