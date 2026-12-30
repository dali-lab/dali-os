import type { WorkspaceType } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { fileCapabilitiesBulk } from "~/lib/fileAccess.server";
import { getPageAccessBulk, type PageShape } from "~/lib/pageAccess.server";
import { workspaceDriveScope } from "~/drive/lib/drive-crumbs";
import { pageCapabilities } from "~/drive/lib/item-access.server";
import { toCan } from "~/drive/lib/item-can";
import type { HomeItem, HomePlace } from "~/drive/lib/space-ui";

type PlacedPage = PageShape & { workspaceType: WorkspaceType; parentPageId: string | null };
type PlacedFile = { id: string; projectId: string | null; workspaceType: string | null; workspaceId: string | null; folderPageId: string | null };

function scopeAndFolder(userId: string, workspaceType: string, workspaceId: string | null, folderId: string | null): Pick<HomePlace, "scope" | "parentFolderId"> {
  if (workspaceType === "Member") return workspaceId === userId ? { scope: "mine", parentFolderId: folderId } : { scope: "shared", parentFolderId: null };
  const scope = (workspaceDriveScope(workspaceType) ?? "lab") as HomePlace["scope"];
  return { scope, parentFolderId: folderId ?? (scope === "projects" || scope === "education" ? workspaceId : null) };
}

/** Adds to each Home item where it lives and what the viewer may do to it, from the rows it was built from. */
export async function withPlaces<T extends HomeItem>(
  userId: string,
  items: T[],
  rows: { pages: PlacedPage[]; files: PlacedFile[] },
  request: Request,
): Promise<T[]> {
  const ids = new Set(items.map((i) => i.id));
  const pages = rows.pages.filter((p) => ids.has(p.id));
  const files = rows.files.filter((f) => ids.has(f.id));
  const places = new Map<string, HomePlace>();
  const [access, fileCans, favorites] = await Promise.all([
    getPageAccessBulk(userId, pages, request, { withSources: true }),
    fileCapabilitiesBulk(userId, files, request),
    pages.length ? prisma.userFavorite.findMany({ where: { userId, favoritedAt: { not: null }, pageId: { in: pages.map((p) => p.id) } }, select: { pageId: true } }) : [],
  ]);
  const favorited = new Set(favorites.map((f) => f.pageId));
  await Promise.all(
    pages.map(async (p) => {
      const caps = await pageCapabilities(userId, p, request, { withShare: true, access: access.get(p.id) });
      places.set(p.id, { ...scopeAndFolder(userId, p.workspaceType, p.workspaceId, p.parentPageId), can: toCan(caps), favorited: favorited.has(p.id) });
    }),
  );
  for (const f of files) {
    const can = fileCans.get(f.id) ?? { edit: false, share: false };
    places.set(f.id, {
      ...scopeAndFolder(userId, f.projectId ? "Project" : (f.workspaceType ?? "Lab"), f.projectId ?? f.workspaceId, f.folderPageId),
      can: { edit: can.edit, organize: can.edit, delete: can.edit, share: can.share },
      favorited: false,
    });
  }
  return items.map((item) => ({ ...item, place: places.get(item.id) }));
}
