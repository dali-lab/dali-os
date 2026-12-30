import { getPageAccess, type PageAccessResult } from "~/lib/pageAccess.server";
import { getUserRoles } from "~/lib/roles";
import { isReadOnlySpace, projectSpaceState } from "~/lib/space-access.server";
import { canEditProject } from "~/lib/project-access.server";
import { canManageSharing } from "~/lib/page-share-access.server";
import { itemCapabilities, type ItemCapabilities } from "~/lib/item-capabilities";
import type { WorkspaceType } from "~/generated/prisma/client";

type CapabilityPage = {
  id: string;
  workspaceType: WorkspaceType;
  workspaceId: string | null;
  createdById?: string | null;
};

/** Whether a project editor the page walk left without edit (an Education-board instructor) gets it anyway. Never inside a limited folder, an ended project, or for an earlier-term member. */
export async function projectEditorUpgrade(
  userId: string,
  page: Pick<CapabilityPage, "workspaceType" | "workspaceId">,
  access: Pick<PageAccessResult, "canEdit" | "limited">,
  request?: Request,
  memo?: Map<string, Promise<boolean>>,
): Promise<boolean> {
  if (page.workspaceType !== "Project" || !page.workspaceId || access.canEdit || access.limited !== false) return false;
  const projectId = page.workspaceId;
  let pending = memo?.get(projectId);
  if (!pending) {
    pending = projectSpaceState(userId, projectId, request).then((space) =>
      space.archived || space.earlierOnly ? false : canEditProject(userId, projectId, request),
    );
    memo?.set(projectId, pending);
  }
  return pending;
}

/** Whether a limited folder keeps the viewer from changing this page, whatever their role in the workspace. */
export async function lockedOutByLimitedFolder(userId: string, pageId: string, request?: Request): Promise<boolean> {
  const access = await getPageAccess(userId, pageId, request, { withSources: true });
  return access.limited === true && !access.canEdit;
}

/** The one capability table for a page: view, edit, organize, delete, and (with `withShare`) share. */
export async function pageCapabilities(
  userId: string,
  page: CapabilityPage,
  request?: Request,
  opts: { withShare?: boolean; includeArchived?: boolean; access?: PageAccessResult } = {},
): Promise<ItemCapabilities> {
  if (page.workspaceType === "Member" && page.workspaceId === userId) {
    return { view: true, edit: true, organize: true, delete: true, share: true };
  }
  const access =
    opts.access ??
    (await getPageAccess(userId, page.id, request, {
      withSources: true,
      includeArchived: opts.includeArchived,
    }));
  const isLab = page.workspaceType === "Lab" || page.workspaceType === "Core";
  const readOnlySpace = await isReadOnlySpace(userId, page.workspaceType, page.workspaceId, request).then(async (ended) =>
    ended ? !(await getUserRoles(userId, request)).isCore : false,
  );
  const [hasAlumniView, canShare, projectEditor] = await Promise.all([
    isLab && access.canEdit ? getUserRoles(userId, request).then((r) => r.hasAlumniView) : false,
    opts.withShare && access.canView
      ? canManageSharing(
          { id: page.id, workspaceType: page.workspaceType, workspaceId: page.workspaceId, createdById: page.createdById ?? null },
          userId,
          access,
          request,
        )
      : false,
    readOnlySpace ? false : projectEditorUpgrade(userId, page, access, request),
  ]);
  const caps = itemCapabilities({
    access: projectEditor ? { ...access, canView: true, canEdit: true } : access,
    workspaceType: page.workspaceType,
    hasAlumniView,
    canManageSharing: canShare,
    readOnlySpace,
  });
  return caps;
}
