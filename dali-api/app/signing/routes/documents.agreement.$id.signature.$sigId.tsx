import type { Route } from "./+types/documents.agreement.$id.signature.$sigId";
import { loader as coreLoader } from "./core.agreements.$id.signature.$sigId";
import { driveFolderCrumbs } from "~/drive/lib/drive-crumbs.server";
import { requireAuth } from "~/lib/auth";
import { drivePageTrail, type DrivePageAncestry } from "~/components/drive/drive-page-trail";
import { prisma } from "~/lib/db.server";

export { default } from "./core.agreements.$id.signature.$sigId";

export async function loader(args: Route.LoaderArgs) {
  const result = await coreLoader(args as unknown as Parameters<typeof coreLoader>[0]);
  if (result instanceof Response) return result;

  // Look up the agreement's folderPageId so we can build the Drive crumb trail.
  const docId = (result as { documentId?: string }).documentId;
  const auth = await requireAuth(args.request);
  const viewerSub = auth.ok ? auth.user.sub : "";

  let driveCrumbs = null;
  if (docId) {
    const doc = await prisma.signingDocument.findUnique({
      where: { id: docId },
      select: { folderPageId: true },
    });
    driveCrumbs = await driveFolderCrumbs(doc?.folderPageId, viewerSub, args.request);
  }

  return { ...(result as object), driveCrumbs };
}

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const d = data as
      | { documentName?: string; documentId?: string; driveCrumbs?: DrivePageAncestry["driveCrumbs"] }
      | undefined;
    const trail = drivePageTrail({ title: d?.documentName, driveCrumbs: d?.driveCrumbs ?? null }, undefined);
    if (!trail) return null;
    const agreement = { ...trail[trail.length - 1], to: d?.documentId ? `/documents/agreement/${d.documentId}` : undefined };
    return [...trail.slice(0, -1), agreement, { label: "Signed copy" }];
  },
};
