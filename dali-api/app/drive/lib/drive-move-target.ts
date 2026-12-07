import { z } from "zod";
import type { WorkspaceType } from "~/generated/prisma/client";

/** A drive is a workspace: Lab-wide or Core (id null), a project, a course, or someone's My Drive. */
export type Drive = { workspaceType: WorkspaceType; workspaceId: string | null };

export type MoveTarget = {
  /** The destination folder; null is the top level of the destination drive. */
  folderId: string | null;
  /** The drive for a top-level move. A folder carries its own drive, so this only has to agree with it. */
  drive?: Drive | null;
  beforeId?: string | null;
};

export const GROUP_ROOT_ERROR = "Open a project or course first. Nothing can be filed at the top of this group.";

export const MovePageBodySchema = z.object({
  parentPageId: z.string().min(1).nullable(),
  beforeId: z.string().min(1).nullable().optional(),
  workspaceType: z.enum(["Lab", "Core", "Project", "EducationOffering"]).optional(),
  workspaceId: z.string().min(1).nullable().optional(),
});

export type MovePageBody = z.infer<typeof MovePageBodySchema>;

export function targetFromBody(body: MovePageBody): MoveTarget | Response {
  if (!body.workspaceType) return { folderId: body.parentPageId, beforeId: body.beforeId };
  const topLevel = body.workspaceType === "Lab" || body.workspaceType === "Core";
  if (!topLevel && !body.workspaceId) {
    return Response.json({ error: GROUP_ROOT_ERROR }, { status: 400 });
  }
  return {
    folderId: body.parentPageId,
    beforeId: body.beforeId,
    drive: { workspaceType: body.workspaceType, workspaceId: topLevel ? null : body.workspaceId! },
  };
}
