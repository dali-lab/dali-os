import type { Prisma, WorkspaceType } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { afterCommit, emit, memberActor, SYSTEM, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { resolveContentType } from "~/lib/file-type";
import { deleteObjects } from "~/lib/s3.server";
import { isFileStoreKey } from "~/lib/upload-keys";

type Via = "mcp";
type Meta = Record<string, Prisma.InputJsonValue>;

type Common = { actorId: string; request?: Request; via?: Via; auditMetadata?: Meta };

const viaMeta = (via?: Via): Meta => (via ? { via } : {});

export type NewFile = {
  title: string;
  workspaceType?: WorkspaceType | null;
  workspaceId?: string | null;
  projectId?: string | null;
  folderPageId?: string | null;
  sessionId?: string | null;
};

export type NewFileVersion = { s3Key: string; fileName: string; contentType: string; sizeBytes: number };

const withResolvedType = (version: NewFileVersion): NewFileVersion => ({
  ...version,
  contentType: resolveContentType(version.fileName, version.contentType) || "application/octet-stream",
});

export async function createFileWithVersion(
  args: Common & { file: NewFile; version: NewFileVersion },
  tx?: EventTx,
): Promise<{ id: string; versionId: string }> {
  const { file, version, actorId } = args;
  return withEventsTx(tx, async (db) => {
    const created = await db.projectFile.create({
      data: {
        title: file.title,
        ...(file.workspaceType !== undefined ? { workspaceType: file.workspaceType } : {}),
        ...(file.workspaceId !== undefined ? { workspaceId: file.workspaceId } : {}),
        ...(file.projectId ? { projectId: file.projectId } : {}),
        ...(file.folderPageId !== undefined ? { folderPageId: file.folderPageId } : {}),
        ...(file.folderPageId ? { linkAccess: "Inherit" as const } : {}),
        ...(file.sessionId ? { sessionId: file.sessionId } : {}),
      },
      select: { id: true },
    });
    const createdVersion = await db.projectFileVersion.create({
      data: { fileId: created.id, ...withResolvedType(version), uploadedById: actorId },
      select: { id: true },
    });
    await db.projectFile.update({
      where: { id: created.id },
      data: { currentVersionId: createdVersion.id },
    });
    await emit(db, {
      type: "file.uploaded",
      entityId: created.id,
      actor: memberActor(actorId),
      data: {
        workspaceType: file.workspaceType ?? null,
        workspaceId: file.workspaceId ?? null,
        projectId: file.projectId ?? null,
        folderPageId: file.folderPageId ?? null,
        versionId: createdVersion.id,
      },
      request: args.request,
      auditMetadata: { title: file.title, ...viaMeta(args.via), ...args.auditMetadata },
    });
    return { id: created.id, versionId: createdVersion.id };
  });
}

export async function addFileVersion(
  args: Common & { fileId: string; version: NewFileVersion },
  tx?: EventTx,
): Promise<{ versionId: string }> {
  const { fileId, version, actorId } = args;
  return withEventsTx(tx, async (db) => {
    const created = await db.projectFileVersion.create({
      data: { fileId, ...withResolvedType(version), uploadedById: actorId },
      select: { id: true },
    });
    await db.projectFile.update({ where: { id: fileId }, data: { currentVersionId: created.id } });
    await emit(db, {
      type: "file.version_added",
      entityId: fileId,
      actor: memberActor(actorId),
      data: { versionId: created.id },
      request: args.request,
      auditMetadata: { ...viaMeta(args.via), ...args.auditMetadata },
    });
    return { versionId: created.id };
  });
}

const PLACE = { title: true, workspaceType: true, workspaceId: true, projectId: true } as const;

export async function trashFile(
  args: Common & { fileId: string; extra?: Prisma.ProjectFileUpdateManyMutationInput },
  tx?: EventTx,
): Promise<boolean> {
  const file = await prisma.projectFile.findUnique({ where: { id: args.fileId }, select: PLACE });
  if (!file) return false;
  return withEventsTx(tx, async (db) => {
    const { count } = await db.projectFile.updateMany({
      where: { id: args.fileId, archivedAt: null },
      data: { ...args.extra, archivedAt: new Date() },
    });
    if (count === 0) return false;
    await emit(db, {
      type: "file.trashed",
      entityId: args.fileId,
      actor: memberActor(args.actorId),
      data: { workspaceType: file.workspaceType, workspaceId: file.workspaceId, projectId: file.projectId },
      request: args.request,
      auditMetadata: { title: file.title, ...viaMeta(args.via), ...args.auditMetadata },
    });
    return true;
  });
}

export async function restoreFile(
  args: Common & { fileId: string; rehome?: boolean },
  tx?: EventTx,
): Promise<void> {
  const file = await prisma.projectFile.findUnique({ where: { id: args.fileId }, select: { title: true } });
  await withEventsTx(tx, async (db) => {
    await db.projectFile.update({
      where: { id: args.fileId },
      data: { archivedAt: null, ...(args.rehome ? { folderPageId: null } : {}) },
    });
    await emit(db, {
      type: "file.restored",
      entityId: args.fileId,
      actor: memberActor(args.actorId),
      data: {},
      request: args.request,
      auditMetadata: { type: "file", ...(file ? { title: file.title } : {}), ...viaMeta(args.via), ...args.auditMetadata },
    });
  });
}

export type PurgeFileResult = { storageDeleted: Promise<boolean>; objectKeys: string[] };

export async function purgeFile(
  args: Omit<Common, "actorId"> & { actorId: string | null; fileId: string },
  tx?: EventTx,
): Promise<PurgeFileResult> {
  const file = await prisma.projectFile.findUnique({ where: { id: args.fileId }, select: PLACE });
  let storageDeleted: Promise<boolean> = Promise.resolve(true);
  let objectKeys: string[] = [];
  await withEventsTx(tx, async (db) => {
    const versions = await db.projectFileVersion.findMany({ where: { fileId: args.fileId }, select: { s3Key: true } });
    const keys = [...new Set(versions.map((v) => v.s3Key))];
    await db.projectFile.delete({ where: { id: args.fileId } });
    const shared = keys.length
      ? await db.projectFileVersion.findMany({ where: { s3Key: { in: keys } }, select: { s3Key: true } })
      : [];
    const stillUsed = new Set(shared.map((v) => v.s3Key));
    const orphaned = keys.filter((k) => !stillUsed.has(k) && isFileStoreKey(k));
    objectKeys = orphaned;
    if (orphaned.length) {
      let settle: (ok: boolean) => void = () => {};
      storageDeleted = new Promise<boolean>((resolve) => (settle = resolve));
      afterCommit(() => {
        deleteObjects(orphaned).then(
          () => settle(true),
          (err) => {
            console.error(
              "file purge: could not delete stored objects for",
              args.fileId,
              orphaned,
              err instanceof Error ? err.message : "unknown error",
            );
            settle(false);
          },
        );
      });
    }
    await emit(db, {
      type: "file.purged",
      entityId: args.fileId,
      actor: args.actorId ? memberActor(args.actorId) : SYSTEM,
      data: {
        workspaceType: file?.workspaceType ?? null,
        workspaceId: file?.workspaceId ?? null,
        projectId: file?.projectId ?? null,
      },
      request: args.request,
      auditMetadata: { type: "file", ...(file ? { title: file.title } : {}), ...viaMeta(args.via), ...args.auditMetadata },
    });
  });
  return { storageDeleted, objectKeys };
}

export async function moveFile(
  args: Common & { fileId: string; folderPageId: string | null; data?: Prisma.ProjectFileUncheckedUpdateInput },
  tx?: EventTx,
): Promise<void> {
  const file = await prisma.projectFile.findUnique({ where: { id: args.fileId }, select: { folderPageId: true } });
  await withEventsTx(tx, async (db) => {
    await db.projectFile.update({
      where: { id: args.fileId },
      data: { ...args.data, folderPageId: args.folderPageId },
    });
    await emit(db, {
      type: "file.moved",
      entityId: args.fileId,
      actor: memberActor(args.actorId),
      data: { fromFolderPageId: file?.folderPageId ?? null, toFolderPageId: args.folderPageId },
      request: args.request,
    });
  });
}

const FILE_FIELDS = ["title", "partnerVisible", "sessionId"] as const;

export async function updateFile(
  args: Common & { fileId: string; data: Prisma.ProjectFileUncheckedUpdateInput },
  tx?: EventTx,
): Promise<void> {
  const fields = FILE_FIELDS.filter((f) => f in args.data);
  await withEventsTx(tx, async (db) => {
    await db.projectFile.update({ where: { id: args.fileId }, data: args.data });
    if (fields.length === 0) return;
    await emit(db, {
      type: "file.updated",
      entityId: args.fileId,
      actor: memberActor(args.actorId),
      data: { fields },
      request: args.request,
      auditMetadata: fields.includes("partnerVisible")
        ? { partnerVisible: args.data.partnerVisible as boolean, ...viaMeta(args.via), ...args.auditMetadata }
        : undefined,
    });
  });
}
