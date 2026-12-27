import type { AuthSuccess } from "~/lib/auth";
import { loadEducationWorkspaces, loadProjectWorkspaceGroups } from "~/drive/lib/drive-hub.server";
import type { DriveScopeArgs } from "~/drive/lib/drive-scopes.server";

/** What every drive load needs about the viewer: their projects and courses under the selected term, and their roles. */
export async function buildDriveScopeArgs({
  auth,
  isCore,
  termId,
  request,
  withOwners = false,
}: {
  auth: AuthSuccess;
  isCore: boolean;
  /** The selected term; null under "All terms". */
  termId: string | null;
  request: Request;
  withOwners?: boolean;
}): Promise<DriveScopeArgs> {
  const viewer = { userId: auth.user.sub, isCore, termId };
  const [projects, educationWorkspaces] = await Promise.all([
    loadProjectWorkspaceGroups(viewer),
    loadEducationWorkspaces(viewer),
  ]);
  return {
    auth,
    projectWorkspaces: projects.mine,
    otherProjectWorkspaces: projects.others,
    educationWorkspaces,
    canManageAgreements: isCore,
    isCore,
    request,
    withOwners,
  };
}
