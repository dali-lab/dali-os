import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember, isLabMember, getUserRoles } from "~/lib/roles";
import { isOfferingManager } from "~/lib/offering-manager.server";
import { pageCapabilities } from "~/drive/lib/item-access.server";
import { canEditFile, canManageFileSharing } from "~/lib/fileAccess.server";
import { offeringSpaceState, projectSpaceState } from "~/lib/space-access.server";
import { logAuditEvent } from "~/lib/audit";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { emitPageMoved } from "~/drive/lib/page-moved.server";
import type { Prisma, WorkspaceType } from "~/generated/prisma/client";
import { MAX_PAGE_DEPTH, collectSubtree, createLabPage, createProjectPage } from "~/lib/pages.server";
import { isHttpError } from "~/lib/http-error";
import {
  loadAncestorChain,
  chainDepth,
  chainHasAncestor,
  type ChainRow,
} from "~/drive/lib/page-ancestry.server";
import {
  isHiringFolder,
  HIRING_FOLDER_DELETE_ERROR,
  isRoot,
  nearestRoot,
  rootBoundMoveError,
  ROOT_MOVE_ERROR,
  ROOT_DELETE_ERROR,
  SYSTEM_FOLDER_MOVE_ERROR,
  CLEARED_FOLDER_TYPE,
} from "~/drive/lib/drive-roots";
import { clearTypeIfLeavingRoot } from "~/drive/lib/drive-receivers.server";
import { findRoot } from "~/drive/lib/drive-roots.server";
import { uniqueTitle } from "~/drive/lib/page-names.server";
import { getPageAccess, getPageAccessBulk, PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";
import { canViewFile } from "~/lib/fileAccess.server";
import { createPage } from "~/drive/lib/page-create.server";
import { copyPageContent } from "~/drive/lib/page-copy.server";
import { copyObject, isS3Configured } from "~/lib/s3.server";
import { addToNotebook, loadManageableNotebook } from "~/drive/lib/notebook-access.server";
import {
  createFileWithVersion,
  moveFile,
  restoreFile,
  trashFile,
  updateFile,
  type NewFileVersion,
} from "~/drive/lib/file-lifecycle.server";
import { restorePageSubtree, trashPage } from "~/drive/lib/page-trash.server";
import { canEditPageMetadata, isRenamableWorkspace, resolveRenameTitle } from "~/drive/lib/page-rename.server";
import { GROUP_ROOT_ERROR, type Drive, type MoveTarget } from "~/drive/lib/drive-move-target";
import { updatePage } from "~/drive/lib/page-update.server";

// Forms, notes and notebooks import this service, so it reaches them lazily to keep the domains one-way.
const formAccess = () => import("~/forms/lib/form-access.server");
const formWrites = () => import("~/forms/lib/form-page.server");

async function canManageForm(userId: string, formId: string, request?: Request): Promise<boolean> {
  return (await formAccess()).canManageFormPlacement(userId, formId, request);
}

export type DriveItemType = "page" | "file" | "form" | "agreement" | "rubric";
export type DriveItemRef = { type: DriveItemType; id: string };
export type Via = "mcp";

export type { Drive, MoveTarget };

export type MovedFrom = {
  workspaceType: WorkspaceType;
  workspaceId: string | null;
  parentPageId: string | null;
};

export type Failure = { ok: false; status: number; error: string } | { ok: false; response: Response };

export type ItemMoved = {
  ok: true;
  from: MovedFrom;
  to: MovedFrom;
  workspaceChanged: boolean;
  /** The name the item ended up with when it had to be numbered to avoid a clash. */
  renamedTo: string | null;
  descendants: number;
  files: number;
  clearedReceivers: string[];
};

export type MoveResult = ItemMoved | Failure;

export const MEMBER_DEST_ERROR = "Nothing can be moved into My Drive";
const ARTIFACT_HOME_ERROR = "Agreements and rubrics only live in the Core drive";
const CORE_DRIVE: Drive = { workspaceType: "Core", workspaceId: null };

function fail(status: number, error: string): Failure {
  return { ok: false, status, error };
}

function thrown(err: unknown): Failure {
  if (isHttpError(err)) return fail(err.status, err.message);
  throw err;
}

export function failureResponse(result: Failure): Response {
  return "response" in result ? result.response : Response.json({ error: result.error }, { status: result.status });
}

export async function failureParts(result: Failure): Promise<{ error: string; status: number }> {
  if (!("response" in result)) return { error: result.error, status: result.status };
  const body = (await result.response.json().catch(() => ({}))) as { error?: string };
  return { error: body.error ?? "Couldn't complete that", status: result.response.status };
}

const sameDrive = (a: Drive, b: Drive) => a.workspaceType === b.workspaceType && a.workspaceId === b.workspaceId;

export function driveOf(row: { workspaceType: WorkspaceType; workspaceId: string | null }): Drive {
  return { workspaceType: row.workspaceType, workspaceId: row.workspaceId };
}

type FileScope = { projectId: string | null; workspaceType: WorkspaceType | null; workspaceId: string | null };

export function fileDrive(file: FileScope): Drive {
  if (file.projectId) return { workspaceType: "Project", workspaceId: file.projectId };
  return { workspaceType: file.workspaceType ?? "Lab", workspaceId: file.workspaceType ? file.workspaceId : null };
}

function fileScopeData(dest: Drive): Prisma.ProjectFileUncheckedUpdateManyInput {
  if (dest.workspaceType === "Project") return { projectId: dest.workspaceId, workspaceType: null, workspaceId: null };
  return { projectId: null, workspaceType: dest.workspaceType, workspaceId: dest.workspaceId };
}

function validDriveShape(d: Drive): boolean {
  return d.workspaceType === "Lab" || d.workspaceType === "Core" ? d.workspaceId === null : d.workspaceId !== null;
}

/** A top-level move or create in the Core drive lands in the Core root, which holds everything in that drive. */
async function inCoreRoot(target: MoveTarget, current: Drive): Promise<MoveTarget> {
  if (target.folderId || (target.drive ?? current).workspaceType !== "Core") return target;
  return { ...target, folderId: await findRoot("core") };
}

async function canEditDrive(userId: string, dest: Drive, request?: Request): Promise<boolean> {
  if (dest.workspaceType === "Member") return dest.workspaceId === userId;
  if (dest.workspaceType === "Lab") return isLabMember(userId, request);
  if (dest.workspaceType === "Core") return isCore(userId, request);
  if (dest.workspaceType === "EducationOffering") {
    if ((await offeringSpaceState(userId, dest.workspaceId!, request)).archived && !(await isCore(userId, request))) return false;
    return isOfferingManager(userId, dest.workspaceId!);
  }
  const space = await projectSpaceState(userId, dest.workspaceId!, request);
  if (await isCore(userId, request)) return true;
  if (space.archived) return false;
  return !space.earlierOnly && (await isProjectMember(userId, dest.workspaceId!));
}

const limitedScopeId = (chain: ReadonlyArray<ChainRow>) => chain.find((row) => row.scopeKind !== null)?.id ?? null;

type Resolved = { ok: true; dest: Drive; chain: ChainRow[] };

/**
 * The drive an item lands in: the destination folder's own, or the explicit drive for a top-level move,
 * or (neither given) the drive it already sits in.
 */
async function resolveDestination(target: MoveTarget, current: Drive): Promise<Resolved | Failure> {
  const chain = target.folderId ? await loadAncestorChain(target.folderId) : [];
  let dest: Drive;
  if (target.folderId) {
    const folder = chain[0];
    if (!folder || folder.archivedAt !== null) return fail(404, "Folder not found");
    dest = driveOf(folder);
    if (target.drive && !sameDrive(target.drive, dest)) return fail(400, "That folder isn't in that drive");
  } else {
    dest = target.drive ?? current;
  }
  if (!validDriveShape(dest)) return fail(400, GROUP_ROOT_ERROR);
  if (dest.workspaceType === "Member" && !sameDrive(dest, current)) return fail(400, MEMBER_DEST_ERROR);
  return { ok: true, dest, chain };
}

async function countHeldArtifacts(folderIds: string[]) {
  if (folderIds.length === 0) return 0;
  const [agreements, rubrics] = await Promise.all([
    prisma.signingDocument.count({ where: { folderPageId: { in: folderIds }, archivedAt: null } }),
    prisma.rubric.count({ where: { folderPageId: { in: folderIds } } }),
  ]);
  return agreements + rubrics;
}

async function firstLinkedFormBlocker(folderIds: string[]): Promise<string | null> {
  const forms = await prisma.form.findMany({
    where: { archivedAt: null, OR: [{ id: { in: folderIds } }, { folderPageId: { in: folderIds } }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const { formTrashBlocker } = await import("~/forms/lib/form-usages.server");
  for (const form of forms) {
    const blocker = await formTrashBlocker(form.id);
    if (blocker) return `The form "${form.name}" is in this folder. ${blocker}`;
  }
  return null;
}

async function findFilesInFolders(folderIds: string[]) {
  if (folderIds.length === 0) return [];
  const files = await prisma.projectFile.findMany({
    where: { folderPageId: { in: folderIds } },
    select: { id: true },
  });
  return files.map((f) => f.id);
}

const REORDER_TX = { timeout: 15_000 };

type Common = { userId: string; request?: Request; via?: Via };
type TargetInput = MoveTarget | (() => Promise<MoveTarget | Response>);

async function resolveTarget(input: TargetInput): Promise<MoveTarget | Failure> {
  const resolved = typeof input === "function" ? await input() : input;
  return resolved instanceof Response ? { ok: false, response: resolved } : resolved;
}

export async function moveItem(args: Common & { item: DriveItemRef; target: TargetInput }): Promise<MoveResult> {
  const { item, ...rest } = args;
  switch (item.type) {
    case "file":
      return moveFileItem({ ...rest, fileId: item.id });
    case "agreement":
    case "rubric":
      return moveArtifactItem({ ...rest, artifact: item.type, id: item.id });
    default:
      return movePageItem({ ...rest, pageId: item.id });
  }
}

async function movePageItem({
  pageId,
  userId,
  request,
  target: targetInput,
}: Common & { pageId: string; target: TargetInput }): Promise<MoveResult> {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: {
      id: true,
      title: true,
      parentPageId: true,
      workspaceType: true,
      workspaceId: true,
      kind: true,
      folderType: true,
      processType: true,
      processId: true,
      archivedAt: true,
      createdById: true,
      partnerVisible: true,
      publicVisible: true,
      projectAsOverview: { select: { id: true } },
      projectAsPRD: { select: { id: true } },
      parent: { select: { id: true, kind: true, archivedAt: true } },
    },
  });
  const sourceShapeOk =
    page?.workspaceType === "Lab" || page?.workspaceType === "Core"
      ? page.workspaceId === null
      : (page?.workspaceType === "Project" ||
          page?.workspaceType === "EducationOffering" ||
          page?.workspaceType === "Member") &&
        page.workspaceId !== null;
  if (!page || !sourceShapeOk || page.archivedAt !== null) {
    return fail(404, "Document not found");
  }

  if (isRoot(page)) {
    return fail(400, ROOT_MOVE_ERROR);
  }

  const from: MovedFrom = {
    workspaceType: page.workspaceType,
    workspaceId: page.workspaceId,
    parentPageId: page.parentPageId,
  };
  const resolvedTarget = await resolveTarget(targetInput);
  if ("ok" in resolvedTarget) return resolvedTarget;
  const body = await inCoreRoot(resolvedTarget, driveOf(page));

  if (page.parent?.kind === "Notebook" && page.parent.archivedAt === null && body.folderId !== page.parent.id) {
    try {
      await loadManageableNotebook(page.parent.id, userId, request);
    } catch (err) {
      return thrown(err);
    }
  }

  const isForm = page.kind === "Form";
  const caps = isForm
    ? null
    : await pageCapabilities(userId, page, request, { withShare: true });
  const canManageSource = isForm ? await canManageForm(userId, pageId, request) : caps!.organize;
  if (!canManageSource) {
    return fail(403, isForm ? "You can't move this form" : "You can't move this document");
  }

  const resolved = await resolveDestination(body, driveOf(page));
  if (!resolved.ok) return resolved;
  const { dest, chain: parentChain } = resolved;
  const sameWorkspace = sameDrive(dest, driveOf(page));
  if (!isForm && !sameWorkspace && !caps!.share) {
    return fail(403, "You can't move this document");
  }
  if ((page.folderType || isHiringFolder(page)) && !sameWorkspace) return fail(400, SYSTEM_FOLDER_MOVE_ERROR);

  const needsFiles = !sameWorkspace && page.kind === "Folder";
  const subtreePending: Promise<{ ids: string[]; height: number }> =
    page.kind === "Folder" || page.kind === "Notebook"
      ? collectSubtree(pageId, { includeArchived: true })
      : Promise.resolve({ ids: [], height: 0 });
  const folderIdsPending = subtreePending.then((subtree) =>
    page.kind === "Folder" ? [pageId, ...subtree.ids] : [],
  );
  const sourceChainPending = page.parentPageId ? loadAncestorChain(page.parentPageId) : Promise.resolve([]);
  const appendOnly = !body.beforeId;
  const siblingScope = {
    workspaceType: dest.workspaceType,
    workspaceId: dest.workspaceId,
    parentPageId: body.folderId,
    archivedAt: null,
  };

  const [
    canDest,
    subtree,
    subtreeFolderIds,
    sourceChain,
    parentAccess,
    heldArtifacts,
    movedFileIds,
    siblings,
    lastPosition,
  ] = await Promise.all([
    sameWorkspace || parentChain[0]?.kind === "Notebook" ? Promise.resolve(true) : canEditDrive(userId, dest, request),
    subtreePending,
    folderIdsPending,
    sourceChainPending,
    body.folderId ? getPageAccess(userId, body.folderId, request) : Promise.resolve(null),
    !sameWorkspace && page.workspaceType === "Core"
      ? folderIdsPending.then(countHeldArtifacts)
      : Promise.resolve(0),
    needsFiles ? folderIdsPending.then(findFilesInFolders) : Promise.resolve([] as string[]),
    appendOnly
      ? Promise.resolve([] as { id: string }[])
      : prisma.page.findMany({
          where: siblingScope,
          orderBy: { position: "asc" },
          select: { id: true },
        }),
    appendOnly
      ? prisma.page.aggregate({
          where: { ...siblingScope, id: { not: pageId } },
          _max: { position: true },
        })
      : Promise.resolve(null),
  ]);

  if (!canDest) {
    return fail(403, "You can't move documents into that destination");
  }
  if (limitedScopeId(sourceChain) !== limitedScopeId(parentChain)) {
    const canShare = caps ? caps.share : (await pageCapabilities(userId, page, request, { withShare: true })).share;
    if (!canShare) return fail(403, isForm ? "You can't move this form" : "You can't move this document");
    if (sameWorkspace && !body.folderId && !(await canEditDrive(userId, dest, request))) {
      return fail(403, "You can't move documents into that destination");
    }
  }

  const rootRefusal = rootBoundMoveError(nearestRoot(sourceChain), nearestRoot(parentChain));
  if (rootRefusal) return fail(400, rootRefusal);

  if (body.folderId === pageId) {
    return fail(400, "A document can't be moved into itself");
  }
  if (!sameWorkspace) {
    if (page.projectAsOverview || page.projectAsPRD) {
      return fail(400, "The Overview and PRD docs can't be moved out of their project");
    }
  }
  if (heldArtifacts > 0) {
    return fail(400, "This folder holds agreements or rubrics, which only live in the Core drive. Move them out first.");
  }

  let parentPageId: string | null = null;
  if (body.folderId) {
    const parent = parentChain[0];
    if (parent.kind === "Notebook") {
      if (page.kind !== "FreeForm") return fail(400, "Only documents can be added to a notebook");
      try {
        await addToNotebook(pageId, body.folderId, userId);
      } catch (err) {
        return thrown(err);
      }
      return {
        ok: true,
        from,
        to: { ...driveOf(dest), parentPageId: body.folderId },
        workspaceChanged: !sameWorkspace,
        renamedTo: null,
        descendants: 0,
        files: 0,
        clearedReceivers: [],
      };
    }
    if (parent.kind !== "Folder") {
      return fail(400, "Documents can only nest inside a folder");
    }
    if (!parentAccess?.canEdit) {
      return fail(403, "You can't put things in that folder");
    }
    const depth = chainDepth(parentChain);
    if (depth < 0 || depth + 1 + subtree.height > MAX_PAGE_DEPTH) {
      return fail(400, "Folder is too deeply nested");
    }
    if (chainHasAncestor(parentChain, pageId)) {
      return fail(400, "A document can't be moved into its own descendant");
    }
    parentPageId = body.folderId;
  }

  const movesPlace = !sameWorkspace || parentPageId !== page.parentPageId;
  const title = movesPlace
    ? await uniqueTitle({
        workspaceType: dest.workspaceType,
        workspaceId: dest.workspaceId,
        parentPageId,
        kind: page.kind,
        title: page.title,
        excludeId: pageId,
      })
    : page.title;
  const renamedTo = title === page.title ? null : title;

  const movedPageIds = !sameWorkspace ? subtree.ids : [];

  const fileData: Prisma.ProjectFileUncheckedUpdateManyInput = {
    ...fileScopeData(dest),
    ...(page.workspaceType === "Project" ? { partnerVisible: false } : {}),
    ...(page.workspaceType === "EducationOffering" ? { sessionId: null } : {}),
  };

  const appendPosition = appendOnly ? (lastPosition?._max.position ?? -1) + 1 : null;
  const order = siblings.map((s) => s.id).filter((id) => id !== pageId);
  const beforeIndex = body.beforeId ? order.indexOf(body.beforeId) : -1;
  if (beforeIndex >= 0) order.splice(beforeIndex, 0, pageId);
  else order.push(pageId);

  const leavesProject = page.workspaceType === "Project" && dest.workspaceType !== "Project";
  const leavesMember = page.workspaceType === "Member";
  const personalReset: Prisma.PageUncheckedUpdateInput = leavesMember
    ? { profileVisible: false, labListing: "None", labListingNote: null }
    : {};
  const destGeneralAccess: Prisma.PageUncheckedUpdateInput = isForm
    ? dest.workspaceType !== "Lab"
      ? { linkAccess: "Restricted", linkPermission: "View" }
      : { linkAccess: "LabMembers", linkPermission: "Edit" }
    : { linkAccess: "Inherit", linkPermission: "View" };
  const crossData: Prisma.PageUncheckedUpdateInput = sameWorkspace
    ? {}
    : {
        workspaceType: dest.workspaceType,
        workspaceId: dest.workspaceId,
        pinnedAt: null,
        ...(leavesProject ? { partnerVisible: false, publicVisible: false } : {}),
        ...personalReset,
        ...destGeneralAccess,
      };
  const childData: Prisma.PageUncheckedUpdateInput = {
    workspaceType: dest.workspaceType,
    workspaceId: dest.workspaceId,
    ...(leavesProject ? { partnerVisible: false, publicVisible: false } : {}),
    ...personalReset,
    ...destGeneralAccess,
  };

  await withEvents(async (db) => {
    await db.page.update({
      where: { id: pageId },
      data: {
        parentPageId,
        ...(renamedTo ? { title: renamedTo } : {}),
        ...crossData,
        ...(appendPosition !== null ? { position: appendPosition } : {}),
      },
    });
    if (isForm) {
      await db.form.update({
        where: { id: pageId },
        data: { folderPageId: parentPageId, ...(renamedTo ? { name: renamedTo } : {}) },
      });
    }
    if (movedPageIds.length) await db.page.updateMany({ where: { id: { in: movedPageIds } }, data: childData });
    if (movedFileIds.length) await db.projectFile.updateMany({ where: { id: { in: movedFileIds } }, data: fileData });
    if (!appendOnly) {
      for (const [index, id] of order.entries()) await db.page.update({ where: { id }, data: { position: index } });
    }
    if (movesPlace) {
      if (isForm) {
        await emit(db, {
          type: "form.moved",
          entityId: pageId,
          actor: memberActor(userId),
          data: { folderPageId: parentPageId },
          request,
        });
      } else {
        await emitPageMoved(db, {
          pageId,
          actorId: userId,
          from,
          to: { workspaceType: dest.workspaceType, workspaceId: dest.workspaceId, parentPageId },
          descendants: movedPageIds.length,
          files: movedFileIds.length,
          request,
        });
      }
    }
  }, REORDER_TX);

  const [clearedReceivers] = await Promise.all([
    clearTypeIfLeavingRoot(subtreeFolderIds, userId),
    sameWorkspace
      ? undefined
      : logAuditEvent({
          action: "page.move-workspace",
          userId,
          targetId: pageId,
          metadata: {
            from: { type: page.workspaceType, id: page.workspaceId },
            to: { type: dest.workspaceType, id: dest.workspaceId },
            kind: page.kind,
            descendantCount: movedPageIds.length,
            fileCount: movedFileIds.length,
          },
          request,
        }),
  ]);

  return {
    ok: true,
    from,
    to: { workspaceType: dest.workspaceType, workspaceId: dest.workspaceId, parentPageId },
    workspaceChanged: !sameWorkspace,
    renamedTo,
    descendants: movedPageIds.length,
    files: movedFileIds.length,
    clearedReceivers,
  };
}

async function moveFileItem({
  fileId,
  userId,
  request,
  via,
  target: targetInput,
}: Common & { fileId: string; target: TargetInput }): Promise<MoveResult> {
  const file = await prisma.projectFile.findUnique({
    where: { id: fileId },
    select: {
      id: true,
      title: true,
      projectId: true,
      workspaceType: true,
      workspaceId: true,
      folderPageId: true,
      linkAccess: true,
      linkPermission: true,
      archivedAt: true,
    },
  });
  if (!file || file.archivedAt !== null) return fail(404, "File not found");
  if (!(await canEditFile(userId, file, request))) return fail(403, "You can't move this file");

  const targetOrFailure = await resolveTarget(targetInput);
  if ("ok" in targetOrFailure) return targetOrFailure;
  const current = fileDrive(file);
  const resolvedTarget = await inCoreRoot(targetOrFailure, current);
  const resolved = await resolveDestination(resolvedTarget, current);
  if (!resolved.ok) return resolved;
  const { dest, chain } = resolved;
  const sameWorkspace = sameDrive(dest, current);

  const folder = chain[0];
  if (folder) {
    if (folder.kind !== "Folder") return fail(400, "Files can only go inside a folder");
    if (!(await getPageAccess(userId, folder.id, request)).canEdit) {
      return fail(403, "You can't place items in that folder");
    }
  } else if (!sameWorkspace && !(await canEditDrive(userId, dest, request))) {
    return fail(403, "You can't move files into that destination");
  }

  const sourceChain = file.folderPageId ? await loadAncestorChain(file.folderPageId) : [];
  if (limitedScopeId(sourceChain) !== limitedScopeId(chain)) {
    if (!(await canManageFileSharing(userId, file, request))) return fail(403, "You can't move this file");
    if (sameWorkspace && !folder && !(await canEditDrive(userId, dest, request))) {
      return fail(403, "You can't move files into that destination");
    }
  }
  const rootRefusal = rootBoundMoveError(nearestRoot(sourceChain), nearestRoot(chain));
  if (rootRefusal) return fail(400, rootRefusal);

  const folderPageId = folder?.id ?? null;
  const from: MovedFrom = { ...current, parentPageId: file.folderPageId };
  if (sameWorkspace && folderPageId === file.folderPageId) {
    return {
      ok: true,
      from,
      to: from,
      workspaceChanged: false,
      renamedTo: null,
      descendants: 0,
      files: 0,
      clearedReceivers: [],
    };
  }

  const title = await uniqueTitle({
    workspaceType: dest.workspaceType,
    workspaceId: dest.workspaceId,
    parentPageId: folderPageId,
    kind: "File",
    title: file.title,
    excludeId: file.id,
  });
  const renamedTo = title === file.title ? null : title;
  await moveFile({
    fileId: file.id,
    folderPageId,
    actorId: userId,
    request,
    via,
    data: {
      ...(sameWorkspace
        ? {}
        : {
            ...fileScopeData(dest),
            ...(current.workspaceType === "Project" ? { partnerVisible: false } : {}),
            ...(current.workspaceType === "EducationOffering" ? { sessionId: null } : {}),
          }),
      ...(renamedTo ? { title: renamedTo } : {}),
    },
  });
  await logAuditEvent({
    action: "drive.item.move",
    userId,
    targetId: file.id,
    metadata: { itemType: "file", destFolderPageId: folderPageId, workspaceChanged: !sameWorkspace },
    request,
  });
  return {
    ok: true,
    from,
    to: { ...dest, parentPageId: folderPageId },
    workspaceChanged: !sameWorkspace,
    renamedTo,
    descendants: 0,
    files: 0,
    clearedReceivers: [],
  };
}

async function moveArtifactItem({
  artifact,
  id,
  userId,
  request,
  target: targetInput,
}: Common & { artifact: "agreement" | "rubric"; id: string; target: TargetInput }): Promise<MoveResult> {
  const label = artifact === "agreement" ? "Agreement" : "Rubric";
  const [row, core] = await Promise.all([
    artifact === "agreement"
      ? prisma.signingDocument.findUnique({ where: { id }, select: { folderPageId: true, archivedAt: true } })
      : prisma.rubric.findUnique({ where: { id }, select: { folderPageId: true } }),
    isCore(userId, request),
  ]);
  if (!row || ("archivedAt" in row && row.archivedAt !== null)) return fail(404, `${label} not found`);
  if (!core) return fail(403, `You can't move this ${label.toLowerCase()}`);

  const resolvedTarget = await resolveTarget(targetInput);
  if ("ok" in resolvedTarget) return resolvedTarget;
  if (resolvedTarget.folderId === null) return fail(400, "Pick a folder to move this into");
  const resolved = await resolveDestination(resolvedTarget, CORE_DRIVE);
  if (!resolved.ok) return resolved;
  const { dest, chain } = resolved;
  if (dest.workspaceType !== "Core") return fail(400, ARTIFACT_HOME_ERROR);
  const folder = chain[0];
  if (folder.kind !== "Folder") return fail(404, "Destination folder not found");
  if (!(await getPageAccess(userId, folder.id, request)).canEdit) {
    return fail(403, "You can't place items in that folder");
  }
  const sourceChain = row.folderPageId ? await loadAncestorChain(row.folderPageId) : [];
  const rootRefusal = rootBoundMoveError(nearestRoot(sourceChain), nearestRoot(chain));
  if (rootRefusal) return fail(400, rootRefusal);

  if (artifact === "agreement") {
    await prisma.signingDocument.update({ where: { id }, data: { folderPageId: folder.id } });
  } else {
    await prisma.rubric.update({ where: { id }, data: { folderPageId: folder.id } });
  }
  await logAuditEvent({
    action: "drive.item.move",
    userId,
    targetId: id,
    metadata: { itemType: artifact, destFolderPageId: folder.id },
    request,
  });
  const from: MovedFrom = { ...CORE_DRIVE, parentPageId: row.folderPageId };
  return {
    ok: true,
    from,
    to: { ...CORE_DRIVE, parentPageId: folder.id },
    workspaceChanged: false,
    renamedTo: null,
    descendants: 0,
    files: 0,
    clearedReceivers: [],
  };
}

// ── Trash ────────────────────────────────────────────────────────────────────

export type ItemTrashed = { ok: true; alreadyInTrash: boolean; archivedDescendants: number; archivedFiles: number };
export type TrashResult = ItemTrashed | Failure;

export async function trashItem(
  args: Common & { item: DriveItemRef; onlyIfEmpty?: boolean },
): Promise<TrashResult> {
  switch (args.item.type) {
    case "file":
      return trashFileItem({ ...args, fileId: args.item.id });
    case "agreement":
    case "rubric":
      return fail(400, "Agreements and rubrics can't be moved to Trash");
    default:
      return trashPageItem({ ...args, pageId: args.item.id });
  }
}

async function trashFileItem({ fileId, userId, request, via }: Common & { fileId: string }): Promise<TrashResult> {
  const file = await prisma.projectFile.findUnique({
    where: { id: fileId },
    select: {
      id: true,
      projectId: true,
      workspaceType: true,
      workspaceId: true,
      folderPageId: true,
      linkAccess: true,
      linkPermission: true,
      archivedAt: true,
    },
  });
  if (!file) return fail(404, "File not found");
  if (!(await canEditFile(userId, file, request))) return fail(403, "You can't edit this file");
  if (file.archivedAt !== null) return { ok: true, alreadyInTrash: true, archivedDescendants: 0, archivedFiles: 0 };
  await trashFile({
    fileId,
    actorId: userId,
    request,
    via,
    auditMetadata: { soft: true },
    ...(file.projectId ? { extra: { partnerVisible: false } } : {}),
  });
  return { ok: true, alreadyInTrash: false, archivedDescendants: 0, archivedFiles: 1 };
}

async function trashPageItem({
  pageId,
  userId,
  request,
  via,
  onlyIfEmpty,
}: Common & { pageId: string; onlyIfEmpty?: boolean }): Promise<TrashResult> {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: {
      id: true,
      kind: true,
      workspaceType: true,
      workspaceId: true,
      parentPageId: true,
      folderType: true,
      processType: true,
      processId: true,
      archivedAt: true,
      parent: { select: { id: true, kind: true } },
    },
  });
  if (!page || !isRenamableWorkspace(page)) return fail(404, "Document not found");

  const isForm = page.kind === "Form";
  const allowed = isForm
    ? await canManageForm(userId, pageId, request)
    : (await pageCapabilities(userId, page, request)).delete;
  if (!allowed) return fail(isForm ? 403 : 404, isForm ? "You can't remove this form" : "Document not found");
  if (isRoot(page)) return fail(400, ROOT_DELETE_ERROR);
  if (isHiringFolder(page)) return fail(400, HIRING_FOLDER_DELETE_ERROR);
  if (page.archivedAt !== null) return { ok: true, alreadyInTrash: true, archivedDescendants: 0, archivedFiles: 0 };

  if (isForm) {
    const blocker = await (await import("~/forms/lib/form-usages.server")).formTrashBlocker(pageId);
    if (blocker) return fail(409, blocker);
    await (await formWrites()).setFormArchived(pageId, new Date(), userId, { request });
    return { ok: true, alreadyInTrash: false, archivedDescendants: 0, archivedFiles: 0 };
  }

  if (page.kind === "Notebook") {
    if (onlyIfEmpty) {
      const notes = await prisma.page.count({ where: { parentPageId: pageId, archivedAt: null } });
      if (notes > 0) return fail(409, "This notebook still has notes.");
    }
    try {
      await loadManageableNotebook(pageId, userId, request);
    } catch (err) {
      return thrown(err);
    }
    const out = await trashPage({ pageId, actorId: userId, request, via, notebook: true });
    return { ok: true, alreadyInTrash: false, ...out };
  }

  if (page.parent?.kind === "Notebook") {
    try {
      await (await import("~/calendar/lib/notebooks.server")).trashNote(pageId, userId, undefined, request);
    } catch (err) {
      return thrown(err);
    }
    return { ok: true, alreadyInTrash: false, archivedDescendants: 0, archivedFiles: 0 };
  }

  if (page.kind === "Folder") {
    const folderIds = [pageId, ...(await collectSubtree(pageId)).ids];
    if ((await countHeldArtifacts(folderIds)) > 0) {
      return fail(400, "This folder holds agreements or rubrics, which can't be moved to Trash. Move them out first.");
    }
    const linked = await firstLinkedFormBlocker(folderIds);
    if (linked) return fail(409, linked);
  }

  const reset: Prisma.PageUpdateManyMutationInput =
    page.workspaceType === "Project"
      ? { partnerVisible: false, publicVisible: false }
      : page.workspaceType === "Member"
        ? { profileVisible: false, labListing: "None" }
        : {};
  const out = await trashPage({
    pageId,
    actorId: userId,
    request,
    via,
    files: page.kind === "Folder",
    data: { ...reset, ...CLEARED_FOLDER_TYPE },
  });
  return { ok: true, alreadyInTrash: false, ...out };
}

// ── Restore ──────────────────────────────────────────────────────────────────

export type ItemRestored = {
  ok: true;
  alreadyLive: boolean;
  /** Folders that were in Trash above the item and came back with it. */
  restoredFolders: number;
  /** Set when the item's folder could not come back, so it landed at the top of its drive instead. */
  rehomedTo: Drive | null;
};
export type RestoreResult = ItemRestored | Failure;

export async function restoreItem(args: Common & { item: DriveItemRef }): Promise<RestoreResult> {
  const { item, userId, request, via } = args;
  if (item.type === "agreement" || item.type === "rubric") return fail(400, "Agreements and rubrics aren't in Trash");

  let drive: Drive;
  let folderId: string | null;
  let archivedAt: Date | null;
  let isForm = false;
  let canLeaveLimit: () => Promise<boolean> = async () => true;
  if (item.type === "file") {
    const file = await prisma.projectFile.findUnique({
      where: { id: item.id },
      select: {
        id: true,
        projectId: true,
        workspaceType: true,
        workspaceId: true,
        folderPageId: true,
        archivedAt: true,
        linkAccess: true,
        linkPermission: true,
      },
    });
    if (!file) return fail(404, "File not found");
    if (!(await canEditFile(userId, file, request))) return fail(403, "You can't restore this file");
    canLeaveLimit = () => canManageFileSharing(userId, file, request);
    drive = fileDrive(file);
    folderId = file.folderPageId;
    archivedAt = file.archivedAt;
  } else {
    const page = await prisma.page.findUnique({
      where: { id: item.id },
      select: { id: true, kind: true, workspaceType: true, workspaceId: true, parentPageId: true, archivedAt: true },
    });
    if (!page) return fail(404, "Document not found");
    isForm = page.kind === "Form";
    const caps = isForm ? null : await pageCapabilities(userId, page, request, { includeArchived: true, withShare: true });
    const allowed = caps ? caps.edit : await canManageForm(userId, item.id, request);
    if (!allowed) return fail(403, "You can't restore this document");
    canLeaveLimit = caps
      ? async () => caps.share
      : async () => (await pageCapabilities(userId, page, request, { includeArchived: true, withShare: true })).share;
    drive = driveOf(page);
    folderId = page.parentPageId;
    archivedAt = page.archivedAt;
  }
  if (archivedAt === null) return { ok: true, alreadyLive: true, restoredFolders: 0, rehomedTo: null };

  const chain = folderId ? await loadAncestorChain(folderId) : [];
  const trashedAbove = chain.filter((row) => row.archivedAt !== null);
  const strayed = chain.length > 0 && !sameDrive(driveOf(chain[0]), drive);
  let ancestorsRestorable = !strayed;
  for (const row of ancestorsRestorable ? trashedAbove : []) {
    if (!(await getPageAccess(userId, row.id, request, { includeArchived: true })).canEdit) {
      ancestorsRestorable = false;
      break;
    }
  }
  const rehome = folderId !== null && (chain.length === 0 || strayed || !ancestorsRestorable);
  if (rehome && limitedScopeId(chain) !== null && !(await canLeaveLimit())) {
    return fail(403, item.type === "file" ? "You can't restore this file" : "You can't restore this document");
  }
  const bringBack = rehome ? [] : [...trashedAbove].reverse();

  for (const row of bringBack) {
    await restorePageSubtree({ pageId: row.id, actorId: userId, request, via, subtree: false });
  }
  if (item.type === "file") {
    await restoreFile({ fileId: item.id, actorId: userId, request, via, rehome });
  } else if (isForm) {
    if (rehome) {
      await prisma.page.update({ where: { id: item.id }, data: { parentPageId: null } });
      await prisma.form.update({ where: { id: item.id }, data: { folderPageId: null } });
    }
    await (await formWrites()).setFormArchived(item.id, null, userId, { request });
  } else {
    await restorePageSubtree({ pageId: item.id, actorId: userId, request, via, rehome });
  }
  return {
    ok: true,
    alreadyLive: false,
    restoredFolders: bringBack.length,
    rehomedTo: rehome ? drive : null,
  };
}

// ── Rename ───────────────────────────────────────────────────────────────────

export type ItemRenamed = { ok: true; title: string };

export async function renameItem(
  args: Common & { item: DriveItemRef; title: string },
): Promise<ItemRenamed | Failure> {
  const { item, userId, request, via } = args;
  const requested = args.title.trim();
  if (!requested) return fail(400, "Title is required");

  if (item.type === "file") {
    const file = await prisma.projectFile.findUnique({
      where: { id: item.id },
      select: {
        id: true,
        projectId: true,
        workspaceType: true,
        workspaceId: true,
        folderPageId: true,
        linkAccess: true,
        linkPermission: true,
        archivedAt: true,
      },
    });
    if (!file || file.archivedAt !== null) return fail(404, "File not found");
    if (!(await canEditFile(userId, file, request))) return fail(403, "You can't edit this file");
    const drive = fileDrive(file);
    const title = await uniqueTitle({
      ...drive,
      parentPageId: file.folderPageId,
      kind: "File",
      title: requested,
      excludeId: file.id,
    });
    await updateFile({ fileId: file.id, actorId: userId, request, via, data: { title } });
    return { ok: true, title };
  }
  if (item.type === "agreement" || item.type === "rubric") {
    return fail(400, "Rename agreements and rubrics from their own page");
  }

  const page = await prisma.page.findUnique({
    where: { id: item.id },
    select: { id: true, kind: true, workspaceType: true, workspaceId: true, parentPageId: true, archivedAt: true },
  });
  if (!page || page.archivedAt !== null || !isRenamableWorkspace(page)) return fail(404, "Document not found");
  const isForm = page.kind === "Form";
  const allowed = isForm
    ? await canManageForm(userId, item.id, request)
    : await canEditPageMetadata(userId, page, request);
  if (!allowed) return fail(isForm ? 403 : 404, isForm ? "You can't rename this form" : "Document not found");
  let title: string;
  try {
    title = await resolveRenameTitle(page, requested, userId, request);
  } catch (err) {
    return thrown(err);
  }
  if (isForm) await (await formWrites()).renameForm(item.id, title, userId, { request });
  else await updatePage({ pageId: item.id, data: { title, lastEditedById: userId }, actorId: userId, request });
  return { ok: true, title };
}

// ── Create ───────────────────────────────────────────────────────────────────

export type NewPageKind = "FreeForm" | "Folder" | "Whiteboard" | "Slides" | "Form";
export type ItemCreated = { ok: true; id: string; title: string };

export async function createItem(
  args: Common & {
    kind: NewPageKind;
    title: string;
    folderId: string | null;
    drive?: Drive | null;
  },
): Promise<ItemCreated | Failure> {
  const { kind, userId, request } = args;
  const title = args.title.trim();
  if (!title) return fail(400, "Title is required");

  if (!args.folderId && !args.drive) return fail(400, GROUP_ROOT_ERROR);
  const fallbackDrive = args.drive ?? { workspaceType: "Lab" as const, workspaceId: null };
  const resolved = await resolveDestination(
    await inCoreRoot({ folderId: args.folderId, drive: args.drive }, fallbackDrive),
    fallbackDrive,
  );
  if (!resolved.ok) return resolved;
  const { dest, chain } = resolved;
  if (dest.workspaceType === "Lab" && (await getUserRoles(userId, request)).hasAlumniView) {
    return fail(403, "Alumni can't add to the lab Drive");
  }

  const folder = chain[0];
  if (folder) {
    if (folder.kind !== "Folder") return fail(400, "Pages can only nest inside a folder");
    const depth = chainDepth(chain);
    if (depth < 0 || depth >= MAX_PAGE_DEPTH) return fail(400, "Folder is too deeply nested");
    if (!(await getPageAccess(userId, folder.id, request)).canEdit) {
      return fail(403, "You can't put things in that folder");
    }
  } else if (!(await canEditDrive(userId, dest, request))) {
    return fail(403, "You can't add to that drive");
  }
  const parentPageId = folder?.id ?? null;

  if (kind === "Form") {
    const created = await (await formWrites()).createForm(
      { name: title, folderPageId: parentPageId, createdById: userId, workspace: dest },
      { id: true },
      { request },
    );
    return { ok: true, id: created.id, title };
  }

  let id: string;
  if (dest.workspaceType === "Lab") {
    id = (
      await createLabPage({
        title,
        createdById: userId,
        kind,
        parentPageId,
      })
    ).id;
  } else if (dest.workspaceType === "Core") {
    id = (await createLabPage({ title, createdById: userId, kind, parentPageId, workspace: "Core" })).id;
  } else if (dest.workspaceType === "Project") {
    id = (await createProjectPage({ projectId: dest.workspaceId!, title, createdById: userId, kind, parentPageId })).id;
  } else if (dest.workspaceType === "Member") {
    const { createNote } = await import("~/members/lib/personal-notes-actions.server");
    id = (await createNote(userId, { title, kind, parentPageId })).id;
  } else {
    return fail(400, "Course materials are added from the course");
  }
  const created = await prisma.page.findUnique({ where: { id }, select: { title: true } });
  return { ok: true, id, title: created?.title ?? title };
}

// ── Upload ───────────────────────────────────────────────────────────────────

type FileDestination = { ok: true; dest: Drive; folderId: string | null; title: string };

async function prepareFileDestination(
  args: Common & { title: string; folderId: string | null; drive: Drive },
): Promise<FileDestination | Failure> {
  const { userId, request, drive } = args;
  const title = args.title.trim();
  if (!title) return fail(400, "Title is required");
  const resolved = await resolveDestination(await inCoreRoot({ folderId: args.folderId, drive }, drive), drive);
  if (!resolved.ok) return resolved;
  const { dest, chain } = resolved;

  if (dest.workspaceType === "Lab" && (await getUserRoles(userId, request)).hasAlumniView) {
    return fail(403, "Forbidden");
  }
  if (!(await canEditDrive(userId, dest, request))) return fail(403, "Forbidden");
  if (dest.workspaceType === "Project") {
    const project = await prisma.project.findUnique({ where: { id: dest.workspaceId! }, select: { id: true } });
    if (!project) return fail(404, "Project not found");
  }
  const folder = chain[0];
  if (folder) {
    if (folder.kind !== "Folder") return fail(400, "Files can only go inside a folder");
    if (!(await getPageAccess(userId, folder.id, request)).canEdit) {
      return fail(403, "No edit access to the target folder");
    }
  }
  const unique = await uniqueTitle({
    ...dest,
    parentPageId: folder?.id ?? null,
    kind: "File",
    title,
  });
  return { ok: true, dest, folderId: folder?.id ?? null, title: unique };
}

/** The name an upload would get, checked before the bytes are sent so a refused or renamed upload leaves nothing behind. */
export async function reserveFileName(
  args: Common & { title: string; folderId: string | null; drive: Drive },
): Promise<{ ok: true; title: string } | Failure> {
  const prepared = await prepareFileDestination(args);
  return prepared.ok ? { ok: true, title: prepared.title } : prepared;
}

export async function createFileItem(
  args: Common & { title: string; folderId: string | null; drive: Drive; version: NewFileVersion },
): Promise<{ ok: true; id: string; title: string } | Failure> {
  const prepared = await prepareFileDestination(args);
  if (!prepared.ok) return prepared;
  const { dest, folderId, title } = prepared;
  const created = await createFileWithVersion({
    actorId: args.userId,
    request: args.request,
    via: args.via,
    file:
      dest.workspaceType === "Project"
        ? { projectId: dest.workspaceId, title, folderPageId: folderId }
        : { title, workspaceType: dest.workspaceType, workspaceId: dest.workspaceId, folderPageId: folderId },
    version: args.version,
  });
  return { ok: true, id: created.id, title };
}

// ── Copy ─────────────────────────────────────────────────────────────────────

const COPYABLE_KINDS = new Set(["Folder", "FreeForm", "Whiteboard", "Slides"]);

export type ItemCopied = {
  ok: true;
  id: string;
  title: string;
  to: Drive & { folderId: string | null };
  pages: number;
  files: number;
  /** Items left behind because their kind can't be copied. */
  skipped: number;
};

type CopyRow = { id: string; title: string; kind: string; parentPageId: string | null; iconEmoji: string | null; coverImageUrl: string | null; position: number };

async function resolveCopyDestination(
  userId: string,
  target: Pick<MoveTarget, "folderId" | "drive">,
  request?: Request,
): Promise<{ ok: true; dest: Drive; folderId: string | null; depth: number } | Failure> {
  const chain = target.folderId ? await loadAncestorChain(target.folderId) : [];
  const folder = chain[0];
  if (target.folderId && (!folder || folder.archivedAt !== null)) return fail(404, "Folder not found");
  const dest = folder ? driveOf(folder) : (target.drive ?? null);
  if (!dest || !validDriveShape(dest)) return fail(400, GROUP_ROOT_ERROR);
  if (target.drive && !sameDrive(target.drive, dest)) return fail(400, "That folder isn't in that drive");
  if (dest.workspaceType === "Member" && dest.workspaceId !== userId) return fail(403, "You can't add to that drive");
  if (dest.workspaceType === "Lab" && (await getUserRoles(userId, request)).hasAlumniView) return fail(403, "Alumni can't add to the lab Drive");
  if (folder) {
    if (folder.kind !== "Folder") return fail(400, "Pages can only nest inside a folder");
    const depth = chainDepth(chain);
    if (depth < 0 || depth >= MAX_PAGE_DEPTH) return fail(400, "Folder is too deeply nested");
    if (!(await getPageAccess(userId, folder.id, request)).canEdit) return fail(403, "You can't put things in that folder");
    return { ok: true, dest, folderId: folder.id, depth };
  }
  if (!(await canEditDrive(userId, dest, request))) return fail(403, "You can't add to that drive");
  return { ok: true, dest, folderId: await (dest.workspaceType === "Core" ? findRoot("core") : null), depth: -1 };
}

/** The pages under `rootId` the viewer can see, parents before children, and how many levels deep they go. */
async function collectCopyTree(userId: string, rootId: string, request?: Request) {
  const rows: CopyRow[] = [];
  let frontier = [rootId];
  let levels = 0;
  let skipped = 0;
  for (let level = 0; level < MAX_PAGE_DEPTH && frontier.length > 0; level++) {
    const children = await prisma.page.findMany({
      where: { parentPageId: { in: frontier }, archivedAt: null },
      orderBy: { position: "asc" },
      select: { ...PAGE_ACCESS_SELECT, title: true, kind: true, iconEmoji: true, coverImageUrl: true, position: true },
    });
    const access = await getPageAccessBulk(userId, children, request);
    const visible = children.filter((c) => access.get(c.id)?.canView);
    const copyable = visible.filter((c) => COPYABLE_KINDS.has(c.kind));
    skipped += visible.length - copyable.length;
    rows.push(...copyable);
    frontier = copyable.filter((c) => c.kind === "Folder").map((c) => c.id);
    if (copyable.length > 0) levels = level + 1;
  }
  return { rows, levels, skipped };
}

async function copyFileInto(args: {
  userId: string;
  request?: Request;
  fileId: string;
  title: string;
  dest: Drive;
  folderId: string | null;
}): Promise<string | null> {
  const source = await prisma.projectFile.findUnique({
    where: { id: args.fileId },
    select: { currentVersion: { select: { s3Key: true, fileName: true, contentType: true, sizeBytes: true } } },
  });
  const version = source?.currentVersion;
  if (!version) return null;
  const s3Key = isS3Configured() ? `uploads/${crypto.randomUUID()}/${version.fileName}` : version.s3Key;
  if (s3Key !== version.s3Key) await copyObject(version.s3Key, s3Key);
  const { dest } = args;
  const created = await createFileWithVersion({
    actorId: args.userId,
    request: args.request,
    file:
      dest.workspaceType === "Project"
        ? { projectId: dest.workspaceId, title: args.title, folderPageId: args.folderId }
        : { title: args.title, workspaceType: dest.workspaceType, workspaceId: dest.workspaceId, folderPageId: args.folderId },
    version: { s3Key, fileName: version.fileName, contentType: version.contentType, sizeBytes: version.sizeBytes },
  });
  return created.id;
}

/**
 * Copies a page, folder (with its live contents) or file into a folder or drive the viewer can edit.
 * The source only has to be viewable, so read-only items can be copied out of an ended space.
 */
export async function copyItem(
  args: Common & { item: DriveItemRef; target: Pick<MoveTarget, "folderId" | "drive"> },
): Promise<ItemCopied | Failure> {
  const { item, userId, request } = args;
  if (item.type !== "page" && item.type !== "file") return fail(400, "That kind of item can't be copied yet");

  const resolved = await resolveCopyDestination(userId, args.target, request);
  if (!resolved.ok) return resolved;
  const { dest, folderId, depth } = resolved;
  const to = { ...dest, folderId };

  if (item.type === "file") {
    const file = await prisma.projectFile.findUnique({
      where: { id: item.id },
      select: { id: true, title: true, archivedAt: true, projectId: true, workspaceType: true, workspaceId: true, folderPageId: true, linkAccess: true, linkPermission: true },
    });
    if (!file || file.archivedAt !== null || !(await canViewFile(userId, file, request))) return fail(404, "File not found");
    const title = await uniqueTitle({ ...dest, parentPageId: folderId, kind: "File", title: file.title });
    const id = await copyFileInto({ userId, request, fileId: file.id, title, dest, folderId });
    if (!id) return fail(404, "File not found");
    return { ok: true, id, title, to, pages: 0, files: 1, skipped: 0 };
  }

  const source = await prisma.page.findUnique({
    where: { id: item.id },
    select: { ...PAGE_ACCESS_SELECT, title: true, kind: true, iconEmoji: true, coverImageUrl: true, position: true },
  });
  if (!source || source.archivedAt !== null || !(await getPageAccess(userId, source, request)).canView) return fail(404, "Document not found");
  if (!COPYABLE_KINDS.has(source.kind)) return fail(400, "That kind of item can't be copied yet");

  const tree = source.kind === "Folder" ? await collectCopyTree(userId, source.id, request) : { rows: [], levels: 0, skipped: 0 };
  if (depth >= 0 && depth + 1 + tree.levels > MAX_PAGE_DEPTH) return fail(400, "Folder is too deeply nested");

  const title = await uniqueTitle({ ...dest, parentPageId: folderId, kind: source.kind, title: source.title });
  const last = await prisma.page.findFirst({
    where: { workspaceType: dest.workspaceType, workspaceId: dest.workspaceId, parentPageId: folderId },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const actor = memberActor(userId);
  const make = async (row: CopyRow, parentPageId: string | null, name: string, position: number) => {
    const created = await createPage({
      data: {
        workspaceType: dest.workspaceType,
        workspaceId: dest.workspaceId,
        parentPageId,
        title: name,
        kind: row.kind as never,
        iconEmoji: row.iconEmoji,
        coverImageUrl: row.coverImageUrl,
        position,
        createdById: userId,
        isTemplate: false,
      },
      actor,
      request,
    });
    await copyPageContent(row, created.id, userId);
    return created.id;
  };

  const rootId = await make(source, folderId, title, last ? last.position + 1 : 0);
  const newIds = new Map<string, string>([[source.id, rootId]]);
  let files = 0;
  for (const row of tree.rows) {
    newIds.set(row.id, await make(row, newIds.get(row.parentPageId!) ?? rootId, row.title, row.position));
  }
  if (source.kind === "Folder") {
    const sourceFiles = await prisma.projectFile.findMany({
      where: { folderPageId: { in: [...newIds.keys()] }, archivedAt: null },
      select: { id: true, title: true, folderPageId: true, projectId: true, workspaceType: true, workspaceId: true, linkAccess: true, linkPermission: true },
    });
    for (const file of sourceFiles) {
      if (!(await canViewFile(userId, file, request))) continue;
      const copied = await copyFileInto({ userId, request, fileId: file.id, title: file.title, dest, folderId: newIds.get(file.folderPageId!)! });
      if (copied) files += 1;
    }
  }
  return { ok: true, id: rootId, title, to, pages: newIds.size, files, skipped: tree.skipped };
}
