import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx } from "~/lib/events/emit.server";
import type { EventTx } from "~/lib/events/emit.server";
import {
  assertSharePrincipal,
  groupIdsForUser,
  highestPermission,
  labelShares,
  type ShareRow,
} from "~/lib/page-sharing.server";
import type { SharePermission, SharePrincipalType } from "~/generated/prisma/client";

/** The highest permission `userId` holds on `fileId` by name, directly or through a group. */
export async function sharePermissionForFile(
  fileId: string,
  userId: string,
  request?: Request,
): Promise<SharePermission | null> {
  const groupIds = await groupIdsForUser(userId, request);
  const rows = await prisma.fileShare.findMany({
    where: {
      fileId,
      OR: [
        { principalType: "User", principalId: userId },
        ...(groupIds.length ? [{ principalType: "Group" as const, principalId: { in: groupIds } }] : []),
      ],
    },
    select: { permission: true },
  });
  return highestPermission(rows.map((r) => r.permission));
}

export async function listFileShares(fileId: string): Promise<ShareRow[]> {
  const shares = await prisma.fileShare.findMany({
    where: { fileId },
    orderBy: { createdAt: "asc" },
    select: { id: true, principalType: true, principalId: true, permission: true },
  });
  return labelShares(shares);
}

export type FileShareWriteOptions = { tx?: EventTx; request?: Request; via?: "mcp" };

/** Upsert a named grant. `changed` is true for a new row or a level change, and drives the notification. */
export async function addFileShare(
  fileId: string,
  actorId: string,
  principalType: SharePrincipalType,
  principalId: string,
  permission: SharePermission = "View",
  opts: FileShareWriteOptions = {},
): Promise<{ ok: true; alreadyShared: boolean; changed: boolean }> {
  await assertSharePrincipal(principalType, principalId);

  const existing = await prisma.fileShare.findUnique({
    where: { fileId_principalType_principalId: { fileId, principalType, principalId } },
    select: { id: true, permission: true },
  });
  if (existing && existing.permission === permission) {
    return { ok: true, alreadyShared: true, changed: false };
  }

  await withEventsTx(opts.tx, async (db) => {
    if (existing) {
      await db.fileShare.update({ where: { id: existing.id }, data: { permission } });
    } else {
      await db.fileShare.create({
        data: { fileId, principalType, principalId, permission, createdById: actorId },
      });
    }
    await emit(db, {
      type: "file.shared",
      entityId: fileId,
      actor: memberActor(actorId),
      data: { principalType, principalId, permission },
      request: opts.request,
      auditMetadata: opts.via ? { via: opts.via } : undefined,
    });
  });
  return { ok: true, alreadyShared: existing !== null, changed: true };
}

/** Scoped by fileId as well so a stale share id can't remove a grant on another file. Returns whether a row went. */
export async function removeFileShare(
  fileId: string,
  shareId: string,
  actorId: string,
  opts: FileShareWriteOptions = {},
): Promise<boolean> {
  const share = await prisma.fileShare.findFirst({ where: { id: shareId, fileId }, select: { id: true } });
  if (!share) return false;
  return withEventsTx(opts.tx, async (db) => {
    const { count } = await db.fileShare.deleteMany({ where: { id: shareId, fileId } });
    if (count === 0) return false;
    await emit(db, {
      type: "file.unshared",
      entityId: fileId,
      actor: memberActor(actorId),
      data: { shareId },
      request: opts.request,
      auditMetadata: opts.via ? { via: opts.via } : undefined,
    });
    return true;
  });
}
