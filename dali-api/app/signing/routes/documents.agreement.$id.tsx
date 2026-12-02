import type { Route } from "./+types/documents.agreement.$id";
import { loader as coreLoader } from "./core.agreements.$id";
import { driveFolderCrumbs } from "~/drive/lib/drive-crumbs.server";
import { requireAuth } from "~/lib/auth";
import { drivePageTrail, type DrivePageAncestry } from "~/components/drive/drive-page-trail";

export { action, default } from "./core.agreements.$id";

export async function loader(args: Route.LoaderArgs) {
  const result = await coreLoader(args as unknown as Parameters<typeof coreLoader>[0]);
  // If the core loader redirected, pass it through.
  if (result instanceof Response) return result;
  const doc = (result as { document?: { folderPageId?: string | null } }).document;
  // adminLoader has already authed this request; requireAuth just reads the sub.
  const auth = await requireAuth(args.request);
  const viewerSub = auth.ok ? auth.user.sub : "";
  const driveCrumbs = await driveFolderCrumbs(doc?.folderPageId, viewerSub, args.request);
  return { ...(result as object), driveCrumbs };
}

// Override the coreHandle breadcrumb trail (which roots at Core) so the Drive
// surface shows "Drive › Folder › … › <agreement name>" instead of the Core trail.
export const handle = {
  docKey: "agreement.author",
  docTitle: "Agreements",
  breadcrumbTrail: (data: unknown) => {
    const d = data as { document?: { name?: string }; driveCrumbs?: DrivePageAncestry["driveCrumbs"] } | undefined;
    return drivePageTrail({ title: d?.document?.name, driveCrumbs: d?.driveCrumbs ?? null }, undefined);
  },
};
