import { requireLabViewer } from "~/lib/lab-viewer.server";

// Same audience as Community: current members and alumni.
export async function requireCommunityViewer(request: Request, opts: { allowImpersonatedWrite?: boolean } = {}) {
  const { user, roles } = await requireLabViewer(request, opts);
  return { user, core: roles.isCore };
}
