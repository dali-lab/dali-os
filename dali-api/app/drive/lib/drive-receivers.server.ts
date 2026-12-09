import { isUniqueViolation } from "~/lib/prisma-errors";
import { prisma } from "~/lib/db.server";
import { emit, emitMany, memberActor, SYSTEM, withEvents, type EventTx } from "~/lib/events/emit.server";
import { createPage } from "~/drive/lib/page-create.server";
import { MAX_PAGE_DEPTH } from "~/lib/pages.server";
import { ensureHiringFolder, ensureRoot, rootKeyFor, type RootKey } from "~/drive/lib/drive-roots.server";
import { CLEARED_FOLDER_TYPE, isHiringFolder } from "~/drive/lib/drive-roots";
import {
  CORE_PROCESS_ID,
  HIRING_PROCESS_ID,
  LAB_PROCESS_ID,
  MENTORSHIP_PROCESS_ID,
} from "~/lib/process-ids";
import {
  RECEIVER_LABELS,
  RECEIVER_SLOTS,
  type ReceiverFolderType,
  type ReceiverProcessType,
} from "~/drive/lib/drive-receivers";
import type { FolderType, ProcessType } from "~/generated/prisma/client";

export { RECEIVER_LABELS, RECEIVER_SLOTS, type ReceiverFolderType, type ReceiverProcessType };

export type ReceiverSlot = {
  processType: ProcessType;
  processId: string;
  folderType: ReceiverFolderType;
};

export class ReceiverError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 409 = 400,
  ) {
    super(message);
    this.name = "ReceiverError";
  }
}

export function isReceiverProcessType(value: string): value is ReceiverProcessType {
  return Object.prototype.hasOwnProperty.call(RECEIVER_SLOTS, value);
}

export function isReceiverFolderType(value: string): value is ReceiverFolderType {
  return Object.prototype.hasOwnProperty.call(RECEIVER_LABELS, value);
}

export function acceptsReceiver(processType: string, folderType: string): boolean {
  return isReceiverProcessType(processType) && (RECEIVER_SLOTS[processType] as readonly string[]).includes(folderType);
}

export function receiverProcessId(processType: ReceiverProcessType, rawId?: string | null): string {
  switch (processType) {
    case "Core":
      return CORE_PROCESS_ID;
    case "HiringCycle":
      return HIRING_PROCESS_ID;
    case "Mentorship":
      return MENTORSHIP_PROCESS_ID;
    case "Lab":
      return LAB_PROCESS_ID;
    case "Project":
      return rawId ?? "";
  }
}

export function singletonSlot(
  processType: Exclude<ReceiverProcessType, "Project">,
  folderType: ReceiverFolderType,
): ReceiverSlot {
  return { processType, processId: receiverProcessId(processType), folderType };
}

export function projectSlot(projectId: string, folderType: ReceiverFolderType = "Meetings"): ReceiverSlot {
  return { processType: "Project", processId: projectId, folderType };
}

const ROOT_KEY_FOR_PROCESS: Partial<Record<ProcessType, RootKey>> = {
  Core: "core",
  Mentorship: "mentorship",
};

function sameSlot(a: ReceiverSlot, b: ReceiverSlot): boolean {
  return a.processType === b.processType && a.processId === b.processId && a.folderType === b.folderType;
}

function slotLabel(slot: ReceiverSlot): string {
  return RECEIVER_LABELS[slot.folderType].toLowerCase();
}

type ChainPage = {
  id: string;
  title: string;
  kind: string;
  archivedAt: Date | null;
  parentPageId: string | null;
  workspaceType: string;
  workspaceId: string | null;
  folderType: FolderType | null;
  processType: ProcessType | null;
  processId: string | null;
};

const CHAIN_SELECT = {
  id: true,
  title: true,
  kind: true,
  archivedAt: true,
  parentPageId: true,
  workspaceType: true,
  workspaceId: true,
  folderType: true,
  processType: true,
  processId: true,
} as const;

/** The page itself, then each ancestor up to the top, bounded so a cyclic or broken chain ends. */
async function loadChain(pageId: string): Promise<ChainPage[]> {
  const chain: ChainPage[] = [];
  let id: string | null = pageId;
  while (id !== null && chain.length <= MAX_PAGE_DEPTH + 2) {
    const row: ChainPage | null = await prisma.page.findUnique({ where: { id }, select: CHAIN_SELECT });
    if (!row) break;
    chain.push(row);
    id = row.parentPageId;
  }
  return chain;
}

export async function folderPath(folderId: string): Promise<Array<{ id: string; title: string }>> {
  const chain = await loadChain(folderId);
  return chain.reverse().map((p) => ({ id: p.id, title: p.title }));
}

export async function findReceiver(slot: ReceiverSlot): Promise<string | null> {
  const page = await prisma.page.findFirst({
    where: {
      processType: slot.processType,
      processId: slot.processId,
      folderType: slot.folderType,
      archivedAt: null,
    },
    select: { id: true },
  });
  return page?.id ?? null;
}

function chainIsUnderRoot(chain: ChainPage[], slot: Pick<ReceiverSlot, "processType" | "processId">): boolean {
  const [folder, ...ancestors] = chain;
  if (!folder) return false;
  if (slot.processType === "HiringCycle") return ancestors.some(isHiringFolder);
  const rootKey = ROOT_KEY_FOR_PROCESS[slot.processType];
  if (rootKey) {
    return ancestors.some((a) => a.folderType === "Root" && rootKeyFor(a) === rootKey);
  }
  if (slot.processType === "Project") {
    return folder.workspaceType === "Project" && folder.workspaceId === slot.processId;
  }
  if (slot.processType === "Lab") {
    return (
      folder.workspaceType === "Lab" && folder.workspaceId === null && !ancestors.some((a) => a.folderType === "Root")
    );
  }
  return false;
}

export async function isUnderRoot(
  folderId: string,
  slot: Pick<ReceiverSlot, "processType" | "processId">,
): Promise<boolean> {
  return chainIsUnderRoot(await loadChain(folderId), slot);
}

async function loadLiveFolder(folderId: string): Promise<ChainPage> {
  const folder = await prisma.page.findUnique({ where: { id: folderId }, select: CHAIN_SELECT });
  if (!folder || folder.archivedAt !== null || folder.kind !== "Folder") {
    throw new ReceiverError("Choose a folder that is not in the trash");
  }
  if (folder.folderType === "Root") {
    throw new ReceiverError("A Drive root can't also be a receiver");
  }
  return folder;
}

export async function setReceiver(slot: ReceiverSlot, folderId: string, actorId: string): Promise<void> {
  if (!acceptsReceiver(slot.processType, slot.folderType)) {
    throw new ReceiverError("This process doesn't take that kind of folder");
  }
  const folder = await loadLiveFolder(folderId);

  if (folder.folderType && folder.folderType !== "Root") {
    const typed: ReceiverFolderType = folder.folderType;
    const current: ReceiverSlot | null =
      folder.processType && folder.processId
        ? { processType: folder.processType, processId: folder.processId, folderType: typed }
        : null;
    if (current && sameSlot(current, slot)) return;
    if (current) {
      throw new ReceiverError(
        `This folder already receives ${slotLabel(current)}. Clear that first.`,
        409,
      );
    }
    if (typed !== slot.folderType) {
      throw new ReceiverError(`This folder is marked for ${RECEIVER_LABELS[typed].toLowerCase()}. Clear that first.`, 409);
    }
  }

  const chain = await loadChain(folderId);
  if (!chainIsUnderRoot(chain, slot)) {
    throw new ReceiverError("A receiver has to live inside the folder tree it files for");
  }

  try {
    await withEvents(async (tx) => {
      const previous = await tx.page.findFirst({
        where: {
          processType: slot.processType,
          processId: slot.processId,
          folderType: slot.folderType,
          archivedAt: null,
          id: { not: folderId },
        },
        select: { id: true },
      });
      if (previous) {
        await tx.page.update({
          where: { id: previous.id },
          data: CLEARED_FOLDER_TYPE,
        });
        await emitReceiverChange(tx, previous.id, actorId, "clear", slot);
      }
      await tx.page.update({
        where: { id: folderId },
        data: { folderType: slot.folderType, processType: slot.processType, processId: slot.processId },
      });
      await emitReceiverChange(tx, folderId, actorId, "set", slot, { previousFolderId: previous?.id ?? null });
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const winner = await findReceiver(slot);
    throw new ReceiverError(
      winner && winner !== folderId
        ? `Someone just chose a different folder for ${slotLabel(slot)}. Reload and try again.`
        : "That change collided with another one. Try again.",
      409,
    );
  }
}

async function emitReceiverChange(
  tx: EventTx,
  folderId: string,
  actorId: string | null,
  op: "set" | "clear",
  slot: Pick<ReceiverSlot, "processType" | "processId" | "folderType">,
  auditMetadata?: Record<string, string | null>,
): Promise<void> {
  await emit(tx, {
    type: "document.receiver_changed",
    entityId: folderId,
    actor: actorId ? memberActor(actorId) : SYSTEM,
    data: { op, processType: slot.processType, processId: slot.processId, folderType: slot.folderType },
    auditMetadata,
  });
}

export async function clearReceiver(slot: ReceiverSlot, actorId: string): Promise<string | null> {
  const current = await findReceiver(slot);
  if (!current) return null;
  await withEvents(async (tx) => {
    await tx.page.update({ where: { id: current }, data: CLEARED_FOLDER_TYPE });
    await emitReceiverChange(tx, current, actorId, "clear", slot);
  });
  return current;
}

/** Called after a move: a receiver that left the tree it files for goes back to being a plain folder. */
export async function clearTypeIfLeavingRoot(pageIds: string[], actorId: string | null = null): Promise<string[]> {
  if (pageIds.length === 0) return [];
  const typed = await prisma.page.findMany({
    where: {
      id: { in: pageIds },
      kind: "Folder",
      archivedAt: null,
      folderType: { not: null },
      NOT: { folderType: "Root" },
      processType: { not: null },
    },
    select: { id: true, processType: true, processId: true, folderType: true },
  });
  const leaving: typeof typed = [];
  for (const folder of typed) {
    if (!folder.processType || !folder.processId) continue;
    if (!(await isUnderRoot(folder.id, { processType: folder.processType, processId: folder.processId }))) {
      leaving.push(folder);
    }
  }
  if (leaving.length > 0) {
    await withEvents(async (tx) => {
      await tx.page.updateMany({
        where: { id: { in: leaving.map((f) => f.id) } },
        data: CLEARED_FOLDER_TYPE,
      });
      await emitMany(
        tx,
        leaving.map((f) => ({
          type: "document.receiver_changed" as const,
          entityId: f.id,
          actor: actorId ? memberActor(actorId) : SYSTEM,
          data: { op: "clear" as const, processType: f.processType, processId: f.processId, folderType: f.folderType },
        })),
      );
    });
  }
  return leaving.map((f) => f.id);
}

export async function resolveFilingFolder(
  slot: ReceiverSlot,
  actorId: string,
): Promise<{ folderId: string | null; viaReceiver: boolean }> {
  const receiver = await findReceiver(slot);
  if (receiver) return { folderId: receiver, viaReceiver: true };
  if (slot.processType === "Project" && slot.folderType === "Meetings") {
    return { folderId: await ensureProjectMeetingsReceiver(slot.processId, actorId), viaReceiver: true };
  }
  if (slot.processType === "HiringCycle") return { folderId: await ensureHiringFolder(actorId), viaReceiver: false };
  const rootKey = ROOT_KEY_FOR_PROCESS[slot.processType];
  if (!rootKey) return { folderId: null, viaReceiver: false };
  return { folderId: await ensureRoot(rootKey, actorId), viaReceiver: false };
}

const PROJECT_MEETINGS_TITLE = "Meetings";
const LAB_MEETINGS_LOCK = "lab-meetings-receiver";

/** The Lab Meetings receiver, made when missing: a live top-level General
 *  folder already titled Meetings is adopted, else one is created. The folder's
 *  own sharing is left as it is. */
export async function ensureLabMeetingsReceiver(createdById: string): Promise<string> {
  const slot = singletonSlot("Lab", "Meetings");
  const found = await findReceiver(slot);
  if (found) return found;
  return withEvents(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LAB_MEETINGS_LOCK}))`;
    const marked = await tx.page.findFirst({
      where: { processType: slot.processType, processId: slot.processId, folderType: slot.folderType, archivedAt: null },
      select: { id: true },
    });
    if (marked) return marked.id;
    const mark = { folderType: slot.folderType, processType: slot.processType, processId: slot.processId };
    const existing = await tx.page.findFirst({
      where: {
        workspaceType: "Lab",
        workspaceId: null,
        parentPageId: null,
        kind: "Folder",
        title: PROJECT_MEETINGS_TITLE,
        archivedAt: null,
        folderType: null,
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (existing) {
      await tx.page.update({ where: { id: existing.id }, data: mark });
      return existing.id;
    }
    const last = await tx.page.findFirst({
      where: { workspaceType: "Lab", workspaceId: null, parentPageId: null },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    const folder = await createPage(
      {
        data: {
          workspaceType: "Lab",
          workspaceId: null,
          parentPageId: null,
          title: PROJECT_MEETINGS_TITLE,
          kind: "Folder",
          position: last ? last.position + 1 : 0,
          createdById,
          linkAccess: "LabMembers",
          linkPermission: "Edit",
          ...mark,
        },
        actor: SYSTEM,
      },
      tx,
    );
    return folder.id;
  });
}

/** A project with no Meetings receiver gets one made at its top level, so the
 *  folder a project's notebooks land in is the same folder its members can
 *  re-point from folder settings. A live top-level folder already titled
 *  Meetings is adopted rather than duplicated. */
async function ensureProjectMeetingsReceiver(projectId: string, createdById: string): Promise<string> {
  const slot = projectSlot(projectId);
  return withEvents(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR UPDATE`;
    const marked = await tx.page.findFirst({
      where: { processType: slot.processType, processId: slot.processId, folderType: slot.folderType, archivedAt: null },
      select: { id: true },
    });
    if (marked) return marked.id;
    const mark = { folderType: slot.folderType, processType: slot.processType, processId: slot.processId };
    const existing = await tx.page.findFirst({
      where: {
        workspaceType: "Project",
        workspaceId: projectId,
        parentPageId: null,
        kind: "Folder",
        title: PROJECT_MEETINGS_TITLE,
        archivedAt: null,
        folderType: null,
      },
      select: { id: true },
    });
    if (existing) {
      await tx.page.update({ where: { id: existing.id }, data: mark });
      return existing.id;
    }
    const last = await tx.page.findFirst({
      where: { workspaceType: "Project", workspaceId: projectId, parentPageId: null },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    const folder = await createPage(
      {
        data: {
          workspaceType: "Project",
          workspaceId: projectId,
          parentPageId: null,
          title: PROJECT_MEETINGS_TITLE,
          kind: "Folder",
          position: last ? last.position + 1 : 0,
          createdById,
          ...mark,
        },
        actor: SYSTEM,
      },
      tx,
    );
    return folder.id;
  });
}

/** A plain subfolder of `parentId` with the given title, made on first use. It sets no
 *  access of its own, so it takes whatever the parent gives. */
export async function ensureSubfolder(parentId: string, title: string, createdById: string): Promise<string> {
  return withEvents(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`subfolder:${parentId}:${title}`}))`;
    const existing = await tx.page.findFirst({
      where: { parentPageId: parentId, kind: "Folder", title, archivedAt: null, folderType: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    if (existing) return existing.id;
    const parent = await tx.page.findUniqueOrThrow({
      where: { id: parentId },
      select: { workspaceType: true, workspaceId: true },
    });
    const last = await tx.page.findFirst({
      where: { parentPageId: parentId, archivedAt: null },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    const folder = await createPage(
      {
        data: {
          workspaceType: parent.workspaceType,
          workspaceId: parent.workspaceId,
          parentPageId: parentId,
          title,
          kind: "Folder",
          position: last ? last.position + 1 : 0,
          createdById,
          linkAccess: "Inherit",
        },
        actor: SYSTEM,
      },
      tx,
    );
    return folder.id;
  });
}
