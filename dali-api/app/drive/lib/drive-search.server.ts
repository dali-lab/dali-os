import { prisma } from "~/lib/db.server";
import { PAGE_ACCESS_SELECT, getPageAccessBulk } from "~/lib/pageAccess.server";
import { filterViewableFiles } from "~/lib/fileAccess.server";
import { DRIVE_PAGE_KINDS } from "~/drive/lib/drive.server";
import { loadAncestorChains, type LocationChainRow } from "~/drive/lib/page-ancestry.server";
import { findAllRoots, ROOT_KEYS } from "~/drive/lib/drive-roots.server";
import { ALL_PROJECTS_SPACE_KEY } from "~/drive/lib/drive-spaces";

export const TITLE_SEARCH_SCAN = 100;

type Placed = {
  id: string;
  workspaceType: string | null;
  workspaceId: string | null;
  projectId?: string | null;
  /** The page whose ancestors say which root of the Lab a Lab item sits under. */
  chainFrom: string | null;
};

/** The Drive's drive for each item, by item id: the same ids the hub lists, given the viewer's projects in the selected term. */
export async function driveScopeIdsFor(
  viewerId: string,
  items: Placed[],
  termId: string | null,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const projectOf = (i: Placed) => (i.workspaceType === "Project" ? i.workspaceId : (i.projectId ?? null));
  const projectIds = [...new Set(items.flatMap((i) => projectOf(i) ?? []))];
  const labItems = items.filter((i) => !projectOf(i) && i.workspaceType !== "Member" && i.workspaceType !== "EducationOffering" && i.workspaceType !== "Core");
  const [assigned, chains, roots] = await Promise.all([
    projectIds.length
      ? prisma.projectAssignment.findMany({
          where: { userId: viewerId, projectId: { in: projectIds }, ...(termId ? { termId } : {}) },
          select: { projectId: true },
        })
      : [],
    labItems.length ? loadAncestorChains(labItems.flatMap((i) => i.chainFrom ?? [])) : new Map<string, LocationChainRow[]>(),
    labItems.length ? findAllRoots() : null,
  ]);
  const mine = new Set(assigned.map((a) => a.projectId));
  for (const item of items) {
    const project = projectOf(item);
    if (project) out.set(item.id, mine.has(project) ? "projects" : ALL_PROJECTS_SPACE_KEY);
    else if (item.workspaceType === "Member") out.set(item.id, "mine");
    else if (item.workspaceType === "EducationOffering") out.set(item.id, "education");
    else if (item.workspaceType === "Core") out.set(item.id, "core");
    else {
      const chain = item.chainFrom ? (chains.get(item.chainFrom) ?? []) : [];
      const key = ROOT_KEYS.find((k) => roots?.byKey[k] && chain.some((row) => row.id === roots.byKey[k]));
      out.set(item.id, key ?? "lab");
    }
  }
  return out;
}

/**
 * Pages and files whose title holds `q`, in any drive the viewer can open,
 * newest first. Notebook tabs and other people's personal pages are never
 * candidates; everything else goes through the same access checks as the
 * drive listings.
 */
export async function searchDriveTitles({
  userId,
  q,
  termId,
  request,
  limit,
  ownerId,
}: {
  userId: string;
  q: string;
  termId: string | null;
  request: Request;
  limit: number;
  /** Only pages this person created and files whose current version they uploaded. */
  ownerId?: string;
}): Promise<Array<{ id: string; scopeId: string }>> {
  const contains = { contains: q, mode: "insensitive" as const };
  const [pageRows, fileRows] = await Promise.all([
    prisma.page.findMany({
      where: {
        archivedAt: null,
        kind: { in: DRIVE_PAGE_KINDS },
        title: contains,
        ...(ownerId ? { createdById: ownerId } : {}),
        NOT: { parent: { kind: "Notebook" } },
        OR: [{ workspaceType: { not: "Member" } }, { workspaceId: userId }],
      },
      orderBy: { updatedAt: "desc" },
      take: TITLE_SEARCH_SCAN,
      select: PAGE_ACCESS_SELECT,
    }),
    prisma.projectFile.findMany({
      where: {
        archivedAt: null,
        title: contains,
        ...(ownerId ? { currentVersion: { uploadedById: ownerId } } : {}),
        OR: [{ workspaceType: null }, { workspaceType: { not: "Member" } }, { workspaceId: userId }],
      },
      orderBy: { updatedAt: "desc" },
      take: TITLE_SEARCH_SCAN,
      select: { id: true, workspaceType: true, workspaceId: true, projectId: true, folderPageId: true, updatedAt: true },
    }),
  ]);
  const [access, files] = await Promise.all([
    getPageAccessBulk(userId, pageRows, request),
    filterViewableFiles(userId, fileRows, request),
  ]);
  const pages = pageRows.filter((p) => access.get(p.id)?.canView === true);
  const placed: Placed[] = [
    ...pages.map((p) => ({ id: p.id, workspaceType: p.workspaceType, workspaceId: p.workspaceId, chainFrom: p.id })),
    ...files.map((f) => ({ id: f.id, workspaceType: f.workspaceType, workspaceId: f.workspaceId, projectId: f.projectId, chainFrom: f.folderPageId })),
  ];
  const scopeIds = await driveScopeIdsFor(userId, placed, termId);
  const seen = new Set<string>();
  const out: Array<{ id: string; scopeId: string }> = [];
  for (const item of placed) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push({ id: item.id, scopeId: scopeIds.get(item.id)! });
    if (out.length >= limit) break;
  }
  return out;
}
