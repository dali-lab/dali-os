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

import { BadRequestError, ForbiddenError, NotFoundError } from "~/lib/http-error";
import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { sharePermissionFor } from "~/lib/page-sharing.server";
import { resolveGroupMembers } from "~/lib/groups.server";
import { isRoot, ROOT_PUBLIC_ERROR, ROOT_SCOPE_ERROR } from "~/drive/lib/drive-roots";
import type {
  WorkspaceType,
  LinkAccess,
  SharePermission,
  PageKind,
  ScopeKind,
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
): Promise<boolean> {
  switch (page.workspaceType) {
    case "Lab": {
      const { labDocAccess } = await import("~/lib/lab-documents.server");
      const access = await labDocAccess({ id: page.id, createdById: page.createdById }, userId);
      if (access.canManageAccess) return true;
      break;
    }
    case "Member": {
      const { noteAccess } = await import("~/members/lib/personal-notes.server");
      const access = await noteAccess(page.id, userId);
      if (access.isOwner) return true;
      break;
    }
    case "Project": {
      if (page.workspaceId && ((await isCore(userId)) || (await isProjectMember(userId, page.workspaceId)))) {
        return true;
      }
      break;
    }
    case "EducationOffering": {
      if (page.workspaceId) {
        if (await isCore(userId)) return true;
        const instructor = await prisma.instructorAssignment.findFirst({
          where: { userId, offeringId: page.workspaceId },
          select: { id: true },
        });
        if (instructor) return true;
      }
      break;
    }
  }
  // A FullAccess grantee can re-share, whatever the workspace.
  return (await sharePermissionFor(page.id, userId)) === "FullAccess";
}

export type PageShareManagerContext = {
  page: {
    id: string;
    title: string;
    kind: PageKind;
    workspaceType: WorkspaceType;
    workspaceId: string | null;
  };
  // Folder-level access (the "Folder access" section, only meaningful when the
  // page is a Folder). scopeKind null = inherits from the nearest scoped
  // ancestor / workspace default. scopeGroupId is set only when scopeKind=Group.
  scopeKind: ScopeKind | null;
  scopeGroupId: string | null;
  scopePermission: SharePermission | null;
  // The document's owner, pinned atop the people list (like Google's owner row).
  // Member notes: the note owner. Everything else: the creator.
  owner: { id: string; name: string; isYou: boolean } | null;
  // Current General access setting, for the dialog's "General access" row.
  linkAccess: LinkAccess;
  linkPermission: SharePermission;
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
  id: true,
  title: true,
  kind: true,
  workspaceType: true,
  workspaceId: true,
  createdById: true,
  archivedAt: true,
  profileVisible: true,
  labListing: true,
  partnerVisible: true,
  publicVisible: true,
  studentEditable: true,
  linkAccess: true,
  linkPermission: true,
  scopeKind: true,
  scopeGroupId: true,
  scopePermission: true,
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
    scopeKind: page.scopeKind,
    scopeGroupId: page.scopeGroupId,
    scopePermission: page.scopePermission,
    linkAccess: page.linkAccess,
    linkPermission: page.linkPermission,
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
  if (linkAccess === "Public") {
    const target = await prisma.page.findUnique({ where: { id: pageId }, select: { folderType: true } });
    if (target && isRoot(target)) throw new GeneralAccessError(ROOT_PUBLIC_ERROR);
  }
  if (linkAccess === "Public" || linkAccess === "Restricted") {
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

async function groupIncludesCore(groupId: string): Promise<boolean> {
  const core = await prisma.groupDefinition.findUnique({
    where: { systemKey: "core" },
    select: { id: true },
  });
  if (!core) return false;
  if (core.id === groupId) return true;
  const [members, coreMembers] = await Promise.all([
    resolveGroupMembers(groupId),
    resolveGroupMembers(core.id),
  ]);
  const have = new Set(members);
  return coreMembers.every((id) => have.has(id));
}

/**
 * Set a Folder's governing scope — the "Folder access" control. This is the
 * Google-Drive folder-sharing primitive: the scope is inherited by everything
 * inside (getPageAccess walks to the nearest scoped ancestor). Caller MUST gate
 * first (requirePageShareManager). Only Folders carry a scope. Passing
 * scopeKind=null clears it (the folder inherits from its ancestor/workspace).
 *
 * Applying a Group/Private scope closes the lab-open link on the folder AND on
 * everything already inside it. The scope is a *base* grant, not a ceiling —
 * getPageAccess ORs it with each page's own General access — so a child left
 * at "Everyone in the lab" stays lab-visible inside a Core folder, and sharing
 * a folder with Core would silently fail to make its contents confidential.
 * The move endpoint already pushes Restricted down a subtree for exactly this
 * reason; this is the same rule for the same hole.
 */
export async function setFolderScope(
  pageId: string,
  actorId: string,
  input: {
    scopeKind: ScopeKind | null;
    scopeGroupId?: string | null;
    scopePermission?: SharePermission | null;
  },
  tx?: EventTx,
  request?: Request,
): Promise<{ scopeKind: ScopeKind | null; scopeGroupId: string | null; scopePermission: SharePermission | null }> {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: { kind: true, folderType: true },
  });
  if (!page) throw new PageShareNotFoundError();
  if (page.kind !== "Folder") {
    throw new GeneralAccessError("Only folders have folder access");
  }

  const scopeKind = input.scopeKind;
  if (isRoot(page) && scopeKind !== "Group") throw new GeneralAccessError(ROOT_SCOPE_ERROR);
  if (scopeKind == null) {
    await withEventsTx(tx, async (db) => {
      await db.page.update({
        where: { id: pageId },
        data: { scopeKind: null, scopeGroupId: null, scopePermission: null },
      });
      await emit(db, {
        type: "document.folder_scope_changed",
        entityId: pageId,
        actor: memberActor(actorId),
        data: { scopeKind: null, scopeGroupId: null, scopePermission: null, restrictedDescendants: 0 },
        request,
      });
    });
    return { scopeKind: null, scopeGroupId: null, scopePermission: null };
  }

  let scopeGroupId: string | null = null;
  if (scopeKind === "Group") {
    scopeGroupId = input.scopeGroupId ?? null;
    if (!scopeGroupId) throw new GeneralAccessError("Pick a group to share with");
    const group = await prisma.groupDefinition.findUnique({
      where: { id: scopeGroupId },
      select: { id: true },
    });
    if (!group) throw new GeneralAccessError("Unknown group");
    if (isRoot(page) && !(await groupIncludesCore(scopeGroupId))) {
      throw new GeneralAccessError(ROOT_SCOPE_ERROR);
    }
  }

  // Never FullAccess (re-share is a named grant only, same as general access).
  // Default the base grant per kind to match getPageAccess's scopeBase().
  let scopePermission = input.scopePermission ?? (scopeKind === "Lab" ? "View" : "Edit");
  if (scopePermission === "FullAccess") scopePermission = "Edit";

  // Narrowing scopes close the link; "Lab" is itself lab-wide, so it has
  // nothing to close and leaves each page's own setting alone.
  const narrowing = scopeKind === "Group" || scopeKind === "Private";
  const { collectSubtree } = await import("~/lib/pages.server");
  const descendantIds = narrowing ? (await collectSubtree(pageId)).ids : [];

  await withEventsTx(tx, async (db) => {
    await db.page.update({
      where: { id: pageId },
      data: {
        scopeKind,
        scopeGroupId,
        scopePermission,
        ...(narrowing
          ? { linkAccess: "Restricted" as const, linkPermission: "View" as const }
          : {}),
      },
    });
    if (descendantIds.length) {
      await db.page.updateMany({
        where: { id: { in: descendantIds } },
        data: { linkAccess: "Restricted", linkPermission: "View" },
      });
    }
    await emit(db, {
      type: "document.folder_scope_changed",
      entityId: pageId,
      actor: memberActor(actorId),
      data: { scopeKind, scopeGroupId, scopePermission, restrictedDescendants: descendantIds.length },
      request,
    });
  });
  return { scopeKind, scopeGroupId, scopePermission };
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
