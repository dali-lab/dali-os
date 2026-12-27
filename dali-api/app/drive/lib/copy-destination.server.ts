import type { WorkspaceType } from "~/generated/prisma/client";
import { GROUP_ROOT_ERROR, type Drive, type MoveTarget } from "~/drive/lib/drive-move-target";
import { findRoot } from "~/drive/lib/drive-roots.server";
import { chainDepth, loadAncestorChain } from "~/drive/lib/page-ancestry.server";
import { isOfferingManager } from "~/lib/offering-manager.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { MAX_PAGE_DEPTH } from "~/lib/pages.server";
import { getUserRoles, isCore, isLabMember, isProjectMember } from "~/lib/roles";
import { offeringSpaceState, projectSpaceState } from "~/lib/space-access.server";

export type Refusal = { ok: false; status: number; error: string };
export type Failure = Refusal | { ok: false; response: Response };

export function fail(status: number, error: string): Refusal {
  return { ok: false, status, error };
}

export const sameDrive = (a: Drive, b: Drive) => a.workspaceType === b.workspaceType && a.workspaceId === b.workspaceId;

export function driveOf(row: { workspaceType: WorkspaceType; workspaceId: string | null }): Drive {
  return { workspaceType: row.workspaceType, workspaceId: row.workspaceId };
}

export function validDriveShape(d: Drive): boolean {
  return d.workspaceType === "Lab" || d.workspaceType === "Core" ? d.workspaceId === null : d.workspaceId !== null;
}

export async function canEditDrive(userId: string, dest: Drive, request?: Request): Promise<boolean> {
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

export async function resolveCopyDestination(
  userId: string,
  target: Pick<MoveTarget, "folderId" | "drive">,
  request?: Request,
): Promise<{ ok: true; dest: Drive; folderId: string | null; depth: number } | Refusal> {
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

export async function canAddBeside(
  userId: string,
  place: Drive & { parentPageId: string | null },
  request?: Request,
): Promise<boolean> {
  const parent = place.parentPageId ? (await loadAncestorChain(place.parentPageId))[0] : null;
  if (place.workspaceType === "Member" && place.workspaceId !== userId && parent?.kind !== "Notebook") return false;
  if (place.workspaceType === "Lab" && (await getUserRoles(userId, request)).hasAlumniView) return false;
  if (place.parentPageId) return (await getPageAccess(userId, place.parentPageId, request)).canEdit;
  return canEditDrive(userId, place, request);
}
