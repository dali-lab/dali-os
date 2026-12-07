import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { resolveGeneralAccess } from "~/lib/general-access";
import { resolveGroupMembers } from "~/lib/groups.server";
import { currentTerm } from "~/lib/roles";
import { fullName } from "~/lib/display";
import { loadAncestorChains, type LocationChainRow } from "~/drive/lib/page-ancestry.server";
import { driveOf, fileDrive, type Drive, type DriveItemRef, type Failure } from "~/drive/lib/drive-items.server";
import type { MoveTarget } from "~/drive/lib/drive-move-target";
import { diffAccess, mergeChanges, NO_ACCESS_CHANGE, type AccessChange, type AccessEntry } from "~/drive/lib/access-change";
import type { LinkAccess } from "~/generated/prisma/client";

export type Share = { pageId: string; principalType: string; principalId: string; permission?: string };
export type Names = { users: Map<string, string>; groups: Map<string, { name: string; count: number }> };
export type SpaceInfo = { projects: Map<string, { name: string; roster: number }>; offerings: Map<string, { title: string; instructors: number }> };

export const LAB_VIEW: AccessEntry = { key: "lab", label: "Everyone in the lab" };

export const LINK_ENTRIES: Partial<Record<LinkAccess, AccessEntry>> = {
  LabMembers: LAB_VIEW,
  SignedIn: { key: "signed-in", label: "Anyone signed in" },
  Partners: { key: "partners", label: "Partner organizations" },
  Public: { key: "public", label: "Anyone with the link" },
};

const sameDrive = (a: Drive, b: Drive) => a.workspaceType === b.workspaceType && a.workspaceId === b.workspaceId;

export function principalEntry(share: Share, names: Names, viewerId: string): AccessEntry {
  if (share.principalType === "User") {
    return { key: `user:${share.principalId}`, label: share.principalId === viewerId ? "You" : (names.users.get(share.principalId) ?? "Someone") };
  }
  const group = names.groups.get(share.principalId);
  return { key: `group:${share.principalId}`, label: group?.name ?? "A group", ...(group ? { count: group.count } : {}) };
}

export function spaceEntries(drive: Drive, space: SpaceInfo): AccessEntry[] {
  if (drive.workspaceType === "Project" && drive.workspaceId) {
    const project = space.projects.get(drive.workspaceId);
    return [{ key: `project:${drive.workspaceId}`, label: `${project?.name ?? "Project"} project team`, ...(project ? { count: project.roster } : {}) }, LAB_VIEW];
  }
  if (drive.workspaceType === "EducationOffering" && drive.workspaceId) {
    const offering = space.offerings.get(drive.workspaceId);
    return [{ key: `offering:${drive.workspaceId}`, label: `${offering?.title ?? "Course"} instructors`, ...(offering ? { count: offering.instructors } : {}) }, LAB_VIEW];
  }
  return [];
}

/** What a container (a drive and the folders above the item's slot) gives anything placed in it. */
function containerEntries(
  drive: Drive,
  chain: LocationChainRow[],
  ctx: { shares: Share[]; names: Names; space: SpaceInfo; viewerId: string },
): AccessEntry[] {
  const walked: LocationChainRow[] = [];
  let limited = false;
  for (const layer of chain) {
    walked.push(layer);
    if (layer.scopeKind != null) {
      limited = true;
      break;
    }
  }
  const named = walked.flatMap((layer) => ctx.shares.filter((s) => s.pageId === layer.id)).map((s) => principalEntry(s, ctx.names, ctx.viewerId));
  if (limited) return named;
  const general = LINK_ENTRIES[resolveGeneralAccess(walked, drive.workspaceType).linkAccess];
  return [...spaceEntries(drive, ctx.space), ...(general ? [general] : []), ...named];
}

export async function loadContext(userId: string, pageIds: string[], drives: Drive[], ownerIds: string[], request?: Request) {
  const shares = pageIds.length ? await prisma.pageShare.findMany({ where: { pageId: { in: pageIds } }, select: { pageId: true, principalType: true, principalId: true, permission: true } }) : [];
  const userIds = [...new Set([...shares.filter((s) => s.principalType === "User").map((s) => s.principalId), ...ownerIds])];
  const groupIds = [...new Set(shares.filter((s) => s.principalType === "Group").map((s) => s.principalId))];
  const projectIds = [...new Set(drives.filter((d) => d.workspaceType === "Project").map((d) => d.workspaceId!))];
  const offeringIds = [...new Set(drives.filter((d) => d.workspaceType === "EducationOffering").map((d) => d.workspaceId!))];
  const term = projectIds.length ? await currentTerm(request) : null;
  const [users, groups, projects, offerings] = await Promise.all([
    userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } }) : [],
    groupIds.length ? prisma.groupDefinition.findMany({ where: { id: { in: groupIds } }, select: { id: true, name: true } }) : [],
    projectIds.length ? prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true } }) : [],
    offeringIds.length ? prisma.educationOffering.findMany({ where: { id: { in: offeringIds } }, select: { id: true, title: true } }) : [],
  ]);
  const rosters = await Promise.all(projects.map((p) => (term ? prisma.projectAssignment.count({ where: { projectId: p.id, termId: term.id } }) : 0)));
  const instructors = await Promise.all(offerings.map((o) => prisma.instructorAssignment.count({ where: { offeringId: o.id } })));
  const groupCounts = await Promise.all(groups.map(async (g) => (await resolveGroupMembers(g.id)).length));
  return {
    shares,
    viewerId: userId,
    names: {
      users: new Map(users.map((u) => [u.id, fullName(u)])),
      groups: new Map(groups.map((g, i) => [g.id, { name: g.name, count: groupCounts[i] }])),
    } satisfies Names,
    space: {
      projects: new Map(projects.map((p, i) => [p.id, { name: p.name, roster: rosters[i] }])),
      offerings: new Map(offerings.map((o, i) => [o.id, { title: o.title, instructors: instructors[i] }])),
    } satisfies SpaceInfo,
  };
}

type Placed = { ref: DriveItemRef; drive: Drive; parentId: string | null; ownerId: string | null; own: Pick<LocationChainRow, "linkAccess" | "scopeKind"> | null };

async function placeItem(ref: DriveItemRef): Promise<Placed | null> {
  if (ref.type === "file") {
    const file = await prisma.projectFile.findUnique({ where: { id: ref.id }, select: { projectId: true, workspaceType: true, workspaceId: true, folderPageId: true } });
    return file ? { ref, drive: fileDrive(file), parentId: file.folderPageId, ownerId: null, own: null } : null;
  }
  if (ref.type === "agreement" || ref.type === "rubric") return null;
  const page = await prisma.page.findUnique({
    where: { id: ref.id },
    select: { workspaceType: true, workspaceId: true, parentPageId: true, createdById: true, linkAccess: true, scopeKind: true },
  });
  return page ? { ref, drive: driveOf(page), parentId: page.parentPageId, ownerId: page.createdById, own: { linkAccess: page.linkAccess, scopeKind: page.scopeKind } } : null;
}

/** Who gains, loses and keeps access if `items` moved to `target`. Reads only. */
export async function previewMoveAccess({
  items,
  target,
  userId,
  request,
}: {
  items: DriveItemRef[];
  target: MoveTarget;
  userId: string;
  request?: Request;
}): Promise<AccessChange | Failure> {
  let destDrive: Drive | null = target.drive ?? null;
  let destChain: LocationChainRow[] = [];
  if (target.folderId) {
    destChain = (await loadAncestorChains([target.folderId])).get(target.folderId) ?? [];
    if (destChain.length === 0 || destChain[0].archivedAt !== null) return { ok: false, status: 404, error: "Folder not found" };
    if (!(await getPageAccess(userId, target.folderId, request)).canView) return { ok: false, status: 404, error: "Folder not found" };
    destDrive = driveOf(destChain[0]);
  }
  if (!destDrive) return { ok: false, status: 400, error: "Pick where to move it" };

  const placed = (await Promise.all(items.map(placeItem))).filter((p): p is Placed => p !== null);
  if (placed.length === 0) return NO_ACCESS_CHANGE;
  const parentIds = placed.flatMap((p) => (p.parentId ? [p.parentId] : []));
  const chains = await loadAncestorChains(parentIds);
  const pageIds = [...new Set([...destChain.map((r) => r.id), ...parentIds.flatMap((id) => (chains.get(id) ?? []).map((r) => r.id)), ...placed.filter((p) => p.ref.type !== "file").map((p) => p.ref.id)])];
  const ctx = await loadContext(userId, pageIds, [destDrive, ...placed.map((p) => p.drive)], placed.flatMap((p) => (p.ownerId ? [p.ownerId] : [])), request);

  const changes = placed.map((p) => {
    const itemLimited = p.own?.scopeKind != null;
    const from = itemLimited ? [] : containerEntries(p.drive, p.parentId ? (chains.get(p.parentId) ?? []) : [], ctx);
    const to = itemLimited ? [] : containerEntries(destDrive!, destChain, ctx);
    const own: AccessEntry[] = [];
    if (p.ownerId) own.push({ key: `user:${p.ownerId}`, label: p.ownerId === userId ? "You" : (ctx.names.users.get(p.ownerId) ?? "The owner") });
    for (const share of ctx.shares.filter((s) => s.pageId === p.ref.id)) own.push(principalEntry(share, ctx.names, userId));
    const ownGeneral = p.own?.linkAccess ? LINK_ENTRIES[p.own.linkAccess as LinkAccess] : undefined;
    if (ownGeneral) own.push(ownGeneral);
    return diffAccess({ from, to, own, crossSpace: !sameDrive(p.drive, destDrive!) });
  });
  return mergeChanges(changes);
}
