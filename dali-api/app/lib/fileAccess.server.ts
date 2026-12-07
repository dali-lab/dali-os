import { isCore, isProjectMember, isLabMemberOrAlum, getUserRoles } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { spaceDefaultAccess, type GeneralAccess } from "~/lib/general-access";
import { itemCapabilities } from "~/lib/item-capabilities";
import { sharePermissionForFile } from "~/lib/file-sharing.server";
import { PERMISSION_RANK } from "~/lib/page-sharing.server";
import type { SharePermission } from "~/generated/prisma/client";

export interface FileAccessShape {
  /** Needed for named shares and link access; without it only inherited access applies. */
  id?: string;
  projectId?: string | null;
  workspaceType?: string | null;
  workspaceId?: string | null;
  folderPageId?: string | null;
  linkAccess?: string | null;
  linkPermission?: string | null;
}

type Place = { view: boolean; edit: boolean; limited: boolean; folderGeneral?: GeneralAccess };

/** Access from where the file lives: the owner, its folder (the page access walk), its project or the Lab. */
async function placeAccess(userSub: string, file: FileAccessShape, request?: Request): Promise<Place> {
  if (file.workspaceType === "Member") {
    const owner = file.workspaceId === userSub;
    return { view: owner, edit: owner, limited: false };
  }
  if (file.folderPageId) {
    const access = await getPageAccess(userSub, file.folderPageId, request, { withSources: true });
    const isLab = !file.projectId && (file.workspaceType ?? "Lab") === "Lab";
    const isCoreFile = !file.projectId && file.workspaceType === "Core";
    const caps = itemCapabilities({
      access,
      workspaceType: isCoreFile ? "Core" : isLab ? "Lab" : "Project",
      isAlumni: (isLab || isCoreFile) && access.canEdit ? (await getUserRoles(userSub, request)).isAlumni : false,
      canManageSharing: false,
    });
    return { view: caps.view, edit: caps.edit, limited: access.limited === true, folderGeneral: access.generalAccess };
  }
  if (await isCore(userSub, request)) return { view: true, edit: true, limited: false };
  if (file.workspaceType === "Core") return { view: false, edit: false, limited: false };
  const view = await isLabMemberOrAlum(userSub, request);
  if (file.projectId) {
    return { view, edit: await isProjectMember(userSub, file.projectId), limited: false };
  }
  if (file.workspaceType === "Lab") {
    const edit = view && !(await getUserRoles(userSub, request)).isAlumni;
    return { view, edit, limited: false };
  }
  return { view, edit: false, limited: false };
}

export async function inheritedFileView(
  userSub: string,
  file: FileAccessShape,
  request?: Request,
): Promise<boolean> {
  return (await placeAccess(userSub, file, request)).view;
}

export async function inheritedFileEdit(
  userSub: string,
  file: FileAccessShape,
  request?: Request,
): Promise<boolean> {
  return (await placeAccess(userSub, file, request)).edit;
}

/** Named shares, and General access unless the file sits in a limited folder, never counting inherited access. */
export async function fileGrantLevel(
  userSub: string,
  file: FileAccessShape,
  request?: Request,
  limited = false,
  folderGeneral?: GeneralAccess,
): Promise<SharePermission | null> {
  if (!file.id) return null;
  let level = await sharePermissionForFile(file.id, userSub, request);
  if (limited) return level;
  const own = file.linkAccess ?? "Restricted";
  const effective: GeneralAccess =
    own === "Inherit"
      ? (folderGeneral ?? spaceDefaultAccess(file.projectId ? "Project" : (file.workspaceType ?? "Lab")))
      : { linkAccess: own as GeneralAccess["linkAccess"], linkPermission: (file.linkPermission as SharePermission | null | undefined) ?? "View" };
  const linkPermission = effective.linkPermission;
  const linked =
    effective.linkAccess === "LabMembers" ? await isLabMemberOrAlum(userSub, request) : effective.linkAccess === "SignedIn";
  if (linked && (!level || PERMISSION_RANK[linkPermission] > PERMISSION_RANK[level])) {
    level = linkPermission;
  }
  return level;
}

/** Whether `userSub` may view/download the file: inherited access, or a share or link on the file. */
export async function canViewFile(
  userSub: string,
  file: FileAccessShape,
  request?: Request,
): Promise<boolean> {
  const place = await placeAccess(userSub, file, request);
  if (place.view) return true;
  return (await fileGrantLevel(userSub, file, request, place.limited, place.folderGeneral)) !== null;
}

/** Whether `userSub` may edit (rename/reversion/delete) the file. */
export async function canEditFile(
  userSub: string,
  file: FileAccessShape,
  request?: Request,
): Promise<boolean> {
  const place = await placeAccess(userSub, file, request);
  if (place.edit) return true;
  const level = await fileGrantLevel(userSub, file, request, place.limited, place.folderGeneral);
  return level === "Edit" || level === "FullAccess";
}

/** Whether `userSub` may change the file's sharing: it can be edited through where it lives, or they hold FullAccess. */
export async function canManageFileSharing(
  userSub: string,
  file: FileAccessShape,
  request?: Request,
): Promise<boolean> {
  if ((await placeAccess(userSub, file, request)).edit) return true;
  if (!file.id) return false;
  return (await sharePermissionForFile(file.id, userSub, request)) === "FullAccess";
}

type FileWithPlace = FileAccessShape & { id: string };

/** The files in `files` the viewer may see; the inherited check runs once per place (workspace, folder, project). */
export async function filterViewableFiles<T extends FileWithPlace>(
  userSub: string,
  files: T[],
  request?: Request,
): Promise<T[]> {
  const byPlace = new Map<string, Promise<Place>>();
  const allowed = await Promise.all(
    files.map(async (file) => {
      const key = [file.workspaceType, file.workspaceId, file.folderPageId, file.projectId].join(":");
      let pending = byPlace.get(key);
      if (!pending) {
        pending = placeAccess(userSub, file, request);
        byPlace.set(key, pending);
      }
      const place = await pending;
      return place.view || (await fileGrantLevel(userSub, file, request, place.limited, place.folderGeneral)) !== null;
    }),
  );
  return files.filter((_, i) => allowed[i]);
}
