import { isCore, isProjectMember, isLabMember, getUserRoles } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { spaceDefaultAccess, type GeneralAccess } from "~/lib/general-access";
import { itemCapabilities } from "~/lib/item-capabilities";
import { offeringSpaceState, projectSpaceState } from "~/lib/space-access.server";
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

type Place = { view: boolean; edit: boolean; limited: boolean; folderGeneral?: GeneralAccess; readOnly?: boolean };

/** Access from where the file lives: the owner, its folder (the page access walk), its project or the Lab. */
async function placeAccess(userSub: string, file: FileAccessShape, request?: Request): Promise<Place> {
  if (file.workspaceType === "Member") {
    const owner = file.workspaceId === userSub;
    return { view: owner, edit: owner, limited: false };
  }
  const offeringId = file.workspaceType === "EducationOffering" ? file.workspaceId : null;
  const [project, offering] = await Promise.all([
    file.projectId ? projectSpaceState(userSub, file.projectId, request) : null,
    offeringId ? offeringSpaceState(userSub, offeringId, request) : null,
  ]);
  const ended = project?.archived === true || offering?.archived === true;
  const core = await isCore(userSub, request);
  const readOnly = ended && !core;
  if (file.folderPageId) {
    const access = await getPageAccess(userSub, file.folderPageId, request, { withSources: true });
    const isLab = !file.projectId && (file.workspaceType ?? "Lab") === "Lab";
    const isCoreFile = !file.projectId && file.workspaceType === "Core";
    const caps = itemCapabilities({
      access,
      workspaceType: isCoreFile ? "Core" : isLab ? "Lab" : "Project",
      hasAlumniView: (isLab || isCoreFile) && access.canEdit ? (await getUserRoles(userSub, request)).hasAlumniView : false,
      canManageSharing: false,
    });
    // A trashed folder is denied without saying whether it is limited, so ask again for the scope alone.
    const scope =
      access.limited === undefined
        ? await getPageAccess(userSub, file.folderPageId, request, { withSources: true, includeArchived: true })
        : access;
    return { view: caps.view, edit: caps.edit && !readOnly, limited: scope.limited === true, folderGeneral: scope.generalAccess, readOnly };
  }
  if (core) return { view: true, edit: !readOnly, limited: false, readOnly };
  if (file.workspaceType === "Core") return { view: false, edit: false, limited: false };
  const labView = await isLabMember(userSub, request);
  if (file.projectId && project) {
    const view = labView || (project.archived && project.pastReader);
    const edit = !project.archived && !project.earlierOnly && (await isProjectMember(userSub, file.projectId));
    return { view, edit, limited: false, readOnly };
  }
  if (file.workspaceType === "Lab") {
    const edit = labView && !(await getUserRoles(userSub, request)).hasAlumniView;
    return { view: labView, edit, limited: false };
  }
  return { view: labView || (offering?.archived === true && offering.pastReader), edit: false, limited: false, readOnly };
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
    effective.linkAccess === "LabMembers" ? await isLabMember(userSub, request) : effective.linkAccess === "SignedIn";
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

async function fileCanFrom(place: Place, userSub: string, file: FileAccessShape, request?: Request): Promise<{ edit: boolean; share: boolean }> {
  if (place.readOnly) return { edit: false, share: false };
  if (place.edit) return { edit: true, share: true };
  const [level, named] = await Promise.all([
    fileGrantLevel(userSub, file, request, place.limited, place.folderGeneral),
    file.id ? sharePermissionForFile(file.id, userSub, request) : null,
  ]);
  return { edit: level === "Edit" || level === "FullAccess", share: named === "FullAccess" };
}

/** Whether `userSub` may edit (rename/reversion/delete) the file. */
export async function canEditFile(
  userSub: string,
  file: FileAccessShape,
  request?: Request,
): Promise<boolean> {
  return (await fileCanFrom(await placeAccess(userSub, file, request), userSub, file, request)).edit;
}

/** Whether `userSub` may change the file's sharing: it can be edited through where it lives, or they hold FullAccess. */
export async function canManageFileSharing(
  userSub: string,
  file: FileAccessShape,
  request?: Request,
): Promise<boolean> {
  return (await fileCanFrom(await placeAccess(userSub, file, request), userSub, file, request)).share;
}

type FileWithPlace = FileAccessShape & { id: string };

/** Access by place (workspace, folder, project), walked once for each place asked about. */
function placesOnce(userSub: string, request?: Request) {
  const byPlace = new Map<string, Promise<Place>>();
  return (file: FileAccessShape): Promise<Place> => {
    const key = [file.workspaceType, file.workspaceId, file.folderPageId, file.projectId].join(":");
    let pending = byPlace.get(key);
    if (!pending) {
      pending = placeAccess(userSub, file, request);
      byPlace.set(key, pending);
    }
    return pending;
  };
}

/** What the viewer may do to each file, by file id. */
export async function fileCapabilitiesBulk(
  userSub: string,
  files: FileWithPlace[],
  request?: Request,
): Promise<Map<string, { edit: boolean; share: boolean }>> {
  const placeOf = placesOnce(userSub, request);
  return new Map(
    await Promise.all(files.map(async (file) => [file.id, await fileCanFrom(await placeOf(file), userSub, file, request)] as const)),
  );
}

/** The files in `files` the viewer may see. */
export async function filterViewableFiles<T extends FileWithPlace>(
  userSub: string,
  files: T[],
  request?: Request,
): Promise<T[]> {
  const placeOf = placesOnce(userSub, request);
  const allowed = await Promise.all(
    files.map(async (file) => {
      const place = await placeOf(file);
      return place.view || (await fileGrantLevel(userSub, file, request, place.limited, place.folderGeneral)) !== null;
    }),
  );
  return files.filter((_, i) => allowed[i]);
}
