import { getPageAccess } from "~/lib/pageAccess.server";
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

/** The one capability table for a page: view, edit, organize, delete, and (with `withShare`) share. */
export async function pageCapabilities(
  userId: string,
  page: CapabilityPage,
  request?: Request,
  opts: { withShare?: boolean; includeArchived?: boolean } = {},
): Promise<ItemCapabilities> {
  if (page.workspaceType === "Member" && page.workspaceId === userId) {
    return { view: true, edit: true, organize: true, delete: true, share: true };
  }
  const access = await getPageAccess(userId, page.id, request, {
    withSources: true,
    includeArchived: opts.includeArchived,
  });
  const isLab = page.workspaceType === "Lab" || page.workspaceType === "Core";
  const [readOnlySpace, earlierOnly] = await Promise.all([
    isReadOnlySpace(userId, page.workspaceType, page.workspaceId, request).then(async (ended) =>
      ended ? !(await getUserRoles(userId, request)).isCore : false,
    ),
    page.workspaceType === "Project" && page.workspaceId
      ? projectSpaceState(userId, page.workspaceId, request).then((s) => s.earlierOnly)
      : false,
  ]);
  const [hasAlumniView, canShare, projectEditor] = await Promise.all([
    isLab && access.canEdit ? getUserRoles(userId, request).then((r) => r.hasAlumniView) : false,
    opts.withShare && access.canView
      ? canManageSharing(
          { id: page.id, workspaceType: page.workspaceType, workspaceId: page.workspaceId, createdById: page.createdById ?? null },
          userId,
        )
      : false,
    page.workspaceType === "Project" && page.workspaceId && !access.canEdit && !readOnlySpace && !earlierOnly
      ? canEditProject(userId, page.workspaceId, request)
      : false,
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
