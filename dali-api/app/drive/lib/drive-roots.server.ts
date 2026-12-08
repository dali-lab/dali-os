import { isUniqueViolation } from "~/lib/prisma-errors";
import { createPage } from "~/drive/lib/page-create.server";
import { SYSTEM, withEvents } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import {
  CORE_PROCESS_ID,
  HIRING_PROCESS_ID,
  MENTORSHIP_PROCESS_ID,
} from "~/lib/process-ids";
import type { ProcessType, SharePermission } from "~/generated/prisma/client";
import { ensureMentorsGroup } from "~/lib/groups.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { loadAncestorChain } from "~/drive/lib/page-ancestry.server";

export type RootKey = "core" | "mentorship";

export type RootGrant = { groupKey: "core" | "mentors"; permission: SharePermission };

export type RootDef = {
  workspaceType: "Lab" | "Core";
  processType: ProcessType;
  processId: string;
  title: string;
  grants: RootGrant[];
};

export const ROOTS: Record<RootKey, RootDef> = {
  core: {
    workspaceType: "Core",
    processType: "Core",
    processId: CORE_PROCESS_ID,
    title: "Core",
    grants: [{ groupKey: "core", permission: "Edit" }],
  },
  mentorship: {
    workspaceType: "Lab",
    processType: "Mentorship",
    processId: MENTORSHIP_PROCESS_ID,
    title: "Mentorship",
    grants: [
      { groupKey: "mentors", permission: "View" },
      { groupKey: "core", permission: "Edit" },
    ],
  },
};

export const ROOT_KEYS = Object.keys(ROOTS) as RootKey[];

export { isRoot } from "~/drive/lib/drive-roots";

async function groupIdByKey(systemKey: string): Promise<string | null> {
  const group = await prisma.groupDefinition.findUnique({
    where: { systemKey },
    select: { id: true },
  });
  return group?.id ?? null;
}

export async function findRoot(key: RootKey): Promise<string | null> {
  const def = ROOTS[key];
  const page = await prisma.page.findFirst({
    where: {
      processType: def.processType,
      processId: def.processId,
      folderType: "Root",
      archivedAt: null,
    },
    select: { id: true },
  });
  return page?.id ?? null;
}

export function rootKeyFor(page: {
  processType?: string | null;
  processId?: string | null;
}): RootKey | null {
  return (
    ROOT_KEYS.find(
      (k) => ROOTS[k].processType === page.processType && ROOTS[k].processId === page.processId,
    ) ?? null
  );
}

export type LiveRoots = { byKey: Partial<Record<RootKey, string>>; ids: string[] };

export async function findAllRoots(): Promise<LiveRoots> {
  const rows = await prisma.page.findMany({
    where: { folderType: "Root", archivedAt: null },
    select: { id: true, processType: true, processId: true },
  });
  const byKey: Partial<Record<RootKey, string>> = {};
  for (const row of rows) {
    const key = rootKeyFor(row);
    if (key) byKey[key] = row.id;
  }
  return { byKey, ids: rows.map((r) => r.id) };
}

export async function ensureRoot(key: RootKey, createdById: string): Promise<string> {
  const existing = await findRoot(key);
  if (existing) return existing;

  const def = ROOTS[key];
  if (def.grants.some((g) => g.groupKey === "mentors")) await ensureMentorsGroup();
  const grants = await Promise.all(
    def.grants.map(async (g) => {
      const groupId = await groupIdByKey(g.groupKey);
      if (!groupId) throw new Error(`The ${g.groupKey === "core" ? "Core" : "mentors"} group is missing; cannot create the ${def.title} root`);
      return { groupId, permission: g.permission };
    }),
  );

  try {
    const last = await prisma.page.findFirst({
      where: { workspaceType: def.workspaceType, workspaceId: null, parentPageId: null },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    const created = await createPage({
      data: {
        workspaceType: def.workspaceType,
        workspaceId: null,
        parentPageId: null,
        title: def.title,
        kind: "Folder",
        position: last ? last.position + 1 : 0,
        createdById,
        scopeKind: "Private",
        linkAccess: "Restricted",
        linkPermission: "View",
        folderType: "Root",
        processType: def.processType,
        processId: def.processId,
      },
      actor: SYSTEM,
    });

    for (const { groupId, permission } of grants) {
      await prisma.pageShare.upsert({
        where: {
          pageId_principalType_principalId: { pageId: created.id, principalType: "Group", principalId: groupId },
        },
        update: { permission },
        create: { pageId: created.id, principalType: "Group", principalId: groupId, permission, createdById },
      });
    }
    return created.id;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const raced = await findRoot(key);
    if (raced) return raced;
    throw err;
  }
}

export async function ensureAllRoots(createdById: string): Promise<Record<RootKey, string>> {
  const core = await ensureRoot("core", createdById);
  const mentorship = await ensureRoot("mentorship", createdById);
  return { core, mentorship };
}

const HIRING_FOLDER_WHERE = {
  processType: "HiringCycle",
  processId: HIRING_PROCESS_ID,
  folderType: null,
  kind: "Folder",
  archivedAt: null,
} as const;

export async function findHiringFolder(): Promise<string | null> {
  const page = await prisma.page.findFirst({ where: HIRING_FOLDER_WHERE, select: { id: true } });
  return page?.id ?? null;
}

const HIRING_FOLDER_LOCK_KEY = 7_204_001;

/** The Hiring folder, an ordinary folder inside the Core drive; created under the Core root when missing. */
export async function ensureHiringFolder(createdById: string): Promise<string> {
  const existing = await findHiringFolder();
  if (existing) return existing;
  const coreRootId = await ensureRoot("core", createdById);
  return withEvents(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${HIRING_FOLDER_LOCK_KEY})`;
    const raced = await tx.page.findFirst({ where: HIRING_FOLDER_WHERE, select: { id: true } });
    if (raced) return raced.id;
    const last = await tx.page.findFirst({
      where: { workspaceType: "Core", workspaceId: null, parentPageId: coreRootId },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    const created = await createPage(
      {
        data: {
          workspaceType: "Core",
          workspaceId: null,
          parentPageId: coreRootId,
          title: "Hiring",
          kind: "Folder",
          position: last ? last.position + 1 : 0,
          createdById,
          linkAccess: "Inherit",
          linkPermission: "View",
          processType: "HiringCycle",
          processId: HIRING_PROCESS_ID,
        },
        actor: SYSTEM,
      },
      tx,
    );
    return created.id;
  });
}

/** The folder a new item may be created in: `folderPageId` when it's a live folder the user can edit under this root or the Hiring folder, else null. */
export async function editableFolderInRoot(
  userId: string,
  folderPageId: string | null,
  key: RootKey | "hiring",
  request?: Request,
): Promise<string | null> {
  if (!folderPageId) return null;
  const [chain, containerId] = await Promise.all([
    loadAncestorChain(folderPageId),
    key === "hiring" ? findHiringFolder() : findRoot(key),
  ]);
  const folder = chain[0];
  if (!folder || folder.kind !== "Folder" || folder.archivedAt !== null) return null;
  if (!containerId || !chain.some((row) => row.id === containerId)) return null;
  return (await getPageAccess(userId, folderPageId, request)).canEdit ? folderPageId : null;
}
