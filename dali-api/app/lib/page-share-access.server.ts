// Who may manage a page's sharing, plus the general-access setter and the
// "shared with you" notification. This is the AUTHZ layer that sits on top of
// the pure PageShare primitives in page-sharing.server.ts — that module states
// it authorises nothing; this one is its gate.
//
// "Managing sharing" means editing the named access list AND the document-level
// General access setting (Google's "General access" row). The right to do so is
// derived from workspace role, reusing the existing per-workspace gates so the
// rule never diverges from how each workspace already decides who's in charge:
//   - Lab     → the doc's creator or Core — labDocAccess
//   - Member  → the note's owner — noteAccess
//   - Project → Core or a project member — same as requireProjectEditAccess
//   - Education → Core or an assigned instructor
// Plus one cross-workspace addition from the FullAccess tier: anyone granted
// FullAccess on the page may re-share it (that's what FullAccess means).
// In or on a limited folder the workspace role only counts for someone the
// limit lets through (Core or the creator); otherwise a FullAccess share on the
// item or a folder up to the limited one is required.

import { BadRequestError, ForbiddenError, NotFoundError } from "~/lib/http-error";
import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { isOfferingInstructor } from "~/lib/offering-manager.server";
import { sharePermissionFor } from "~/lib/page-sharing.server";
import { PAGE_ACCESS_SELECT, getPageAccess, resolvePageGeneralAccess, type PageAccessResult } from "~/lib/pageAccess.server";
import type { GeneralAccess } from "~/lib/general-access";
import { isRoot, ROOT_PUBLIC_ERROR, ROOT_SCOPE_ERROR } from "~/drive/lib/drive-roots";
import type {
  WorkspaceType,
  LinkAccess,
  SharePermission,
  PageKind,
} from "~/generated/prisma/client";

export class PageShareNotFoundError extends NotFoundError {
  constructor() {
    super("Document not found");
    this.name = "PageShareNotFoundError";
  }
}

export class PageShareForbiddenError extends ForbiddenError {
  constructor(message = "You can't manage this document's sharing") {
    super(message);
    this.name = "PageShareForbiddenError";
  }
}

export class GeneralAccessError extends BadRequestError {
  constructor(message: string) {
    super(message);
    this.name = "GeneralAccessError";
  }
}

/** The page fields the manage check needs — pass the row if you already hold it. */
export type ManagePageShape = {
  id: string;
  workspaceType: WorkspaceType;
  workspaceId: string | null;
  createdById: string | null;
};

/**
 * Non-throwing: may `userId` manage `page`'s sharing? Accepts a loaded row so
 * the document loader (which already holds the page) doesn't re-query.
 */
export async function canManageSharing(
  page: ManagePageShape,
  userId: string,
  knownAccess?: PageAccessResult,
  request?: Request,
): Promise<boolean> {
  const access =
    knownAccess?.limited !== undefined
      ? knownAccess
      : await getPageAccess(userId, page.id, request, { withSources: true, includeArchived: true });
  if (access.limited) {
    const sources = access.sources ?? [];
    if (sources.some((s) => s.principal.type !== "space" && s.principal.type !== "link" && s.permission === "FullAccess")) {
      return true;
    }
    if (!sources.some((s) => s.principal.type === "space" && s.permission === "Edit")) return false;
  }
  switch (page.workspaceType) {
    case "Lab": {
      const { labDocAccess } = await import("~/lib/lab-documents.server");
      const access = await labDocAccess({ id: page.id, createdById: page.createdById }, userId, request);
      if (access.canManageAccess) return true;
      break;
    }
    case "Core": {
      if (await isCore(userId, request)) return true;
      break;
    }
    case "Member": {
      const { noteAccess } = await import("~/members/lib/personal-notes.server");
      const access = await noteAccess(page.id, userId);
      if (access.isOwner) return true;
      break;
    }
    case "Project": {
      if (page.workspaceId && ((await isCore(userId, request)) || (await isProjectMember(userId, page.workspaceId, request)))) {
        return true;
      }
      break;
    }
    case "EducationOffering": {
      if (page.workspaceId) {
        if (await isCore(userId, request)) return true;
        if (await isOfferingInstructor(userId, page.workspaceId)) return true;
      }
      break;
    }
  }
  // A FullAccess grantee can re-share, whatever the workspace.
  return (await sharePermissionFor(page.id, userId, request)) === "FullAccess";
}

export type PageShareManagerContext = {
  page: {
    id: string;
    title: string;
    kind: PageKind;
    workspaceType: WorkspaceType;
    workspaceId: string | null;
  };
  limited: boolean;
  containedItems: number;
  // The document's owner, pinned atop the people list (like Google's owner row).
  // Member notes: the note owner. Everything else: the creator.
  owner: { id: string; name: string; isYou: boolean } | null;
  // Current General access setting, for the dialog's "General access" row.
  linkAccess: LinkAccess;
  linkPermission: SharePermission;
  inFolder: boolean;
  folderGeneralAccess: GeneralAccess | null;
  effectiveGeneralAccess: GeneralAccess;
  // Current workspace-specific visibility toggles, so the dialog renders the
  // right switches with their live values without a second fetch.
  profileVisible: boolean;
  labListing: string;
  partnerVisible: boolean;
  publicVisible: boolean;
  studentEditable: boolean;
  // True only for a Project doc whose project has an active partner — gates the
  // dialog's "Partners" section (there's nothing to share with otherwise).
  hasActivePartner: boolean;
};

const MANAGE_SELECT = {
  ...PAGE_ACCESS_SELECT,
  title: true,
  kind: true,
  profileVisible: true,
  labListing: true,
  partnerVisible: true,
  publicVisible: true,
  studentEditable: true,
  linkAccess: true,
  linkPermission: true,
  scopeKind: true,
} as const;

/**
 * Load a page and assert `userId` may manage its sharing. Returns the context
 * the Share dialog needs. Throws PageShareNotFoundError for a missing/archived
 * page and PageShareForbiddenError when the actor may not manage it.
 */
export async function requirePageShareManager(
  pageId: string,
  userId: string,
): Promise<PageShareManagerContext> {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: MANAGE_SELECT,
  });
  if (!page || page.archivedAt) throw new PageShareNotFoundError();

  const allowed = await canManageSharing(
    {
      id: page.id,
      workspaceType: page.workspaceType,
      workspaceId: page.workspaceId,
      createdById: page.createdById,
    },
    userId,
  );
  if (!allowed) throw new PageShareForbiddenError();

  // Owner = the note owner for Member pages, otherwise the creator.
  const ownerId = page.workspaceType === "Member" ? page.workspaceId : page.createdById;
  let owner: PageShareManagerContext["owner"] = null;
  if (ownerId) {
    const u = await prisma.user.findUnique({
      where: { id: ownerId },
      select: { id: true, firstName: true, lastName: true },
    });
    if (u) {
      owner = {
        id: u.id,
        name: `${u.firstName} ${u.lastName}`.trim() || "Unknown",
        isYou: u.id === userId,
      };
    }
  }

  const parent = page.parentPageId
    ? await prisma.page.findUnique({ where: { id: page.parentPageId }, select: PAGE_ACCESS_SELECT })
    : null;

  let hasActivePartner = false;
  if (page.workspaceType === "Project" && page.workspaceId) {
    const { activeProjectPartnerWhere } = await import("~/partners/lib/partner-access");
    hasActivePartner =
      (await prisma.projectPartner.findFirst({
        where: { projectId: page.workspaceId, ...activeProjectPartnerWhere() },
        select: { id: true },
      })) !== null;
  }

  return {
    page: {
      id: page.id,
      title: page.title,
      kind: page.kind,
      workspaceType: page.workspaceType,
      workspaceId: page.workspaceId,
    },
    owner,
    hasActivePartner,
    limited: page.scopeKind !== null,
    containedItems: page.kind === "Folder" ? await countFolderContents(page.id) : 0,
    linkAccess: page.linkAccess,
    linkPermission: page.linkPermission,
    inFolder: page.parentPageId !== null,
    folderGeneralAccess: parent ? await resolvePageGeneralAccess(parent) : null,
    effectiveGeneralAccess: await resolvePageGeneralAccess(page),
    profileVisible: page.profileVisible,
    labListing: page.labListing,
    partnerVisible: page.partnerVisible,
    publicVisible: page.publicVisible,
    studentEditable: page.studentEditable,
  };
}

/**
 * Set a page's General access. Caller MUST gate first (requirePageShareManager).
 * Enforces the two invariants the model relies on:
 *   - a Public link is view-only (no identity to attribute comment/edit to);
 *   - general access never grants FullAccess (re-share is a named grant only).
 * Restricted normalises linkPermission back to View so a stale higher value
 * can't leak if it's later widened without re-picking a role.
 */
export async function setGeneralAccess(
  pageId: string,
  actorId: string,
  input: { linkAccess: LinkAccess; linkPermission: SharePermission },
  tx?: EventTx,
  request?: Request,
): Promise<{ linkAccess: LinkAccess; linkPermission: SharePermission }> {
  const linkAccess = input.linkAccess;
  let linkPermission = input.linkPermission;
  if (linkPermission === "FullAccess") {
    throw new GeneralAccessError("Links can't grant full access");
  }
  if (linkAccess === "Public" || linkAccess === "Inherit") {
    const target = await prisma.page.findUnique({ where: { id: pageId }, select: { folderType: true, kind: true } });
    if (linkAccess === "Public" && target && isRoot(target)) throw new GeneralAccessError(ROOT_PUBLIC_ERROR);
    if (linkAccess === "Inherit" && target?.kind === "Form") {
      throw new GeneralAccessError("A form's general access is who can fill it, so it can't follow the folder");
    }
  }
  if (linkAccess === "Public" || linkAccess === "Restricted" || linkAccess === "Inherit") {
    linkPermission = "View";
  }
  await withEventsTx(tx, async (db) => {
    await db.page.update({
      where: { id: pageId },
      data: { linkAccess, linkPermission },
    });
    await emit(db, {
      type: "document.access_changed",
      entityId: pageId,
      actor: memberActor(actorId),
      data: { linkAccess, linkPermission },
      request,
    });
  });
  return { linkAccess, linkPermission };
}

/** Live pages and files inside a folder, at any depth. */
export async function countFolderContents(folderId: string): Promise<number> {
  const { collectSubtree } = await import("~/lib/pages.server");
  const { ids } = await collectSubtree(folderId);
  const files = await prisma.projectFile.count({
    where: { folderPageId: { in: [folderId, ...ids] }, archivedAt: null },
  });
  return ids.length + files;
}

/**
 * Limit or unlimit a folder. A limited folder is reached only through the
 * people and groups named on it; the workspace and anything shared above it
 * stop applying to everything inside. Caller MUST gate first
 * (requirePageShareManager). Only folders can be limited, and a Drive root
 * always is.
 */
export async function setFolderLimit(
  pageId: string,
  actorId: string,
  input: { limited: boolean },
  tx?: EventTx,
  request?: Request,
): Promise<{ limited: boolean }> {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: { kind: true, folderType: true },
  });
  if (!page) throw new PageShareNotFoundError();
  if (page.kind !== "Folder") {
    throw new GeneralAccessError("Only folders can limit access");
  }
  if (isRoot(page) && !input.limited) throw new GeneralAccessError(ROOT_SCOPE_ERROR);

  const scopeKind = input.limited ? ("Private" as const) : null;
  await withEventsTx(tx, async (db) => {
    await db.page.update({
      where: { id: pageId },
      data: { scopeKind, scopeGroupId: null, scopePermission: null },
    });
    await emit(db, {
      type: "document.folder_scope_changed",
      entityId: pageId,
      actor: memberActor(actorId),
      data: { scopeKind, scopeGroupId: null, scopePermission: null, restrictedDescendants: 0 },
      request,
    });
  });
  return { limited: input.limited };
}

/**
 * "Shared with you" in-app/desktop notification. Fire-and-forget from the share
 * route; only for named User shares that actually changed (new or level-raised),
 * never groups and never general-access changes.
 */
export async function notifyDocumentShared(args: {
  pageId: string;
  pageTitle: string;
  recipientUserId: string;
  actorId: string;
}): Promise<void> {
  const { notify } = await import("~/lib/notify.server");
  await notify({
    eventType: "document.shared_with_you",
    createdByUserId: args.actorId,
    message: {
      vars: { itemTitle: args.pageTitle },
      link: `/documents/${args.pageId}`,
    },
    recipients: [{ userId: args.recipientUserId }],
  });
}
