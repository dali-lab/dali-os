import { isCore, isLabMemberOrAlum, isProjectMember } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { canViewFile } from "~/lib/fileAccess.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { canListWorkspace } from "~/drive/lib/page-templates.server";
import type { VisibilityRule } from "../types";
import { keyedBy } from "../visibility-keys";

export const DRIVE_VISIBILITY = {
  "drive-page": async (event, viewer, request) => {
    const page = await prisma.page.findUnique({
      where: { id: event.entityId },
      select: { workspaceType: true, workspaceId: true },
    });
    if (!page) return false;
    if (page.workspaceType === "Member") return page.workspaceId === viewer.userId;
    return (await getPageAccess(viewer.userId, event.entityId, request, { includeArchived: true })).canView;
  },
  "drive-file": async (event, viewer, request) => {
    const file = await prisma.projectFile.findUnique({
      where: { id: event.entityId },
      select: {
        id: true,
        projectId: true,
        workspaceType: true,
        workspaceId: true,
        folderPageId: true,
        linkAccess: true,
        linkPermission: true,
      },
    });
    if (!file) return false;
    if (file.workspaceType === "Member") return file.workspaceId === viewer.userId;
    return canViewFile(viewer.userId, file, request);
  },
  "drive-lab": async (_event, viewer, request) => isLabMemberOrAlum(viewer.userId, request),
  "drive-slide-template": keyedBy(["workspaceType", "workspaceId"], async (event, viewer) => {
    const data = (event.data ?? {}) as { workspaceType?: string; workspaceId?: string | null };
    if (data.workspaceType !== "Lab" && data.workspaceType !== "Project") return false;
    return canListWorkspace(viewer.userId, data.workspaceType, data.workspaceId ?? null);
  }),
  "drive-gone": keyedBy(["workspaceType", "workspaceId", "projectId"], async (event, viewer, request) => {
    const data = (event.data ?? {}) as { workspaceType?: string | null; workspaceId?: string | null; projectId?: string | null };
    if (data.workspaceType === "Member") return data.workspaceId === viewer.userId;
    if (event.actorId === viewer.userId) return true;
    if (await isCore(viewer.userId, request)) return true;
    const projectId = data.projectId ?? (data.workspaceType === "Project" ? data.workspaceId : null);
    if (projectId) return isProjectMember(viewer.userId, projectId);
    if (data.workspaceType === "Lab") return isLabMemberOrAlum(viewer.userId, request);
    return false;
  }),
} as const satisfies Record<string, VisibilityRule>;
