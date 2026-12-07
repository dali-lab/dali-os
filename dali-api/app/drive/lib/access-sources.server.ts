import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { resolveGeneralAccess } from "~/lib/general-access";
import { loadAncestorChains } from "~/drive/lib/page-ancestry.server";
import { driveOf } from "~/drive/lib/drive-items.server";
import { LINK_ENTRIES, loadContext, principalEntry, spaceEntries } from "~/drive/lib/access-change.server";
import type { AccessPermission, AccessSourceRow, AccessSources } from "~/drive/lib/access-sources";

/** Who reaches a page through its space and the folders above it, and where each comes from. Direct shares are listed by the share route itself. */
export async function describeAccessSources({
  pageId,
  viewerId,
  request,
}: {
  pageId: string;
  viewerId: string;
  request?: Request;
}): Promise<AccessSources> {
  const none: AccessSources = { rows: [], spaceName: null };
  const [page, chain, access] = await Promise.all([
    prisma.page.findUnique({ where: { id: pageId }, select: { workspaceType: true, workspaceId: true } }),
    loadAncestorChains([pageId]).then((chains) => chains.get(pageId) ?? []),
    getPageAccess(viewerId, pageId, request, { withSources: true }),
  ]);
  if (!page || chain.length === 0 || page.workspaceType === "Member") return none;
  const drive = driveOf(page);

  const walked = [];
  for (const layer of chain) {
    walked.push(layer);
    if (layer.scopeKind != null) break;
  }
  const folders = walked.slice(1);
  const ctx = await loadContext(viewerId, folders.map((f) => f.id), [drive], [], request);

  const rows: AccessSourceRow[] = [];
  for (const folder of folders) {
    for (const share of ctx.shares.filter((s) => s.pageId === folder.id)) {
      const entry = principalEntry(share, ctx.names, viewerId);
      rows.push({
        ...entry,
        permission: (share.permission ?? "View") as AccessPermission,
        origin: "folder",
        originText: `From folder ${folder.title || "Untitled"}`,
        folderId: folder.id,
      });
    }
  }

  const spaceName =
    drive.workspaceType === "Project"
      ? `the ${ctx.space.projects.get(drive.workspaceId!)?.name ?? "project"} space`
      : drive.workspaceType === "EducationOffering"
        ? `the ${ctx.space.offerings.get(drive.workspaceId!)?.title ?? "course"} space`
        : drive.workspaceType === "Core"
          ? "Core"
          : "the lab";
  const originText = drive.workspaceType === "Lab" ? "From the lab" : `From ${spaceName}`;
  let fromSpace = false;
  if (!access.limited) {
    for (const entry of spaceEntries(drive, ctx.space)) {
      fromSpace = true;
      rows.push({
        key: entry.key,
        label: entry.label,
        ...(entry.count !== undefined ? { count: entry.count } : {}),
        permission: entry.key === "lab" ? "View" : "Edit",
        origin: "space",
        originText,
      });
    }
    const general = resolveGeneralAccess(walked, drive.workspaceType);
    const link = LINK_ENTRIES[general.linkAccess];
    if (link && general.index !== 0 && !(general.index < 0 && rows.some((r) => r.key === link.key))) {
      const fromFolder = general.index > 0 ? walked[general.index] : null;
      fromSpace = fromSpace || !fromFolder;
      rows.push({
        key: `general:${link.key}`,
        label: link.label,
        permission: general.linkPermission,
        origin: fromFolder ? "folder" : "space",
        originText: fromFolder ? `From folder ${fromFolder.title || "Untitled"}` : originText,
        ...(fromFolder ? { folderId: fromFolder.id } : {}),
      });
    }
  }
  return { rows, spaceName: fromSpace ? spaceName : null };
}
