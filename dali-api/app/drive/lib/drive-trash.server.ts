import { prisma } from "~/lib/db.server";
import type { Prisma } from "~/generated/prisma/client";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { canEditFile } from "~/lib/fileAccess.server";
import { projectEditorUpgrade } from "~/drive/lib/item-access.server";
import { getUserRoles } from "~/lib/roles";
import { itemCapabilities } from "~/lib/item-capabilities";
import { DRIVE_PAGE_KINDS } from "~/drive/lib/drive.server";
import { restoreItem, type DriveItemRef, type RestoreResult } from "~/drive/lib/drive-items.server";
import { purgePageSubtree, type PurgeSubtreeResult } from "~/drive/lib/page-trash.server";
import { purgeFile } from "~/drive/lib/file-lifecycle.server";
import { logAuditEvent } from "~/lib/audit";
import {
  CURSOR_DONE,
  decodeCursor,
  encodeCursor,
  joinPairCursor,
  keysetAfter,
  splitPairCursor,
  type KeysetCursor,
} from "~/lib/pagination";

export const TRASH_PAGE_SIZE = 50;
export const TRASH_BATCH_SIZE = 200;
export const TRASH_MAX_BATCHES = 10;
export const EMPTY_TRASH_MAX_ROWS = 250;
const TOGETHER_MS = 1000;

const formAccess = () => import("~/forms/lib/form-access.server");
const formUsages = () => import("~/forms/lib/form-usages.server");
const formWrites = () => import("~/forms/lib/form-page.server");

export type TrashItemType = "doc" | "folder" | "form" | "file";

export type TrashItem = {
  id: string;
  type: TrashItemType;
  title: string;
  parentFolderId: string | null;
  archivedAt: string;
  /** Items that were trashed with this one and come back with it. */
  inside: number;
  /** The drive it was in: `mine`, `lab`, `core`, `project:<id>` or `education:<id>`. */
  drive: string;
  /** The project's or course's name, for an item from one. */
  driveName?: string;
};

export type TrashDriveFilter = string;

type PageRow = {
  id: string;
  title: string;
  archivedAt: Date | null;
  kind: string;
  workspaceType: "Lab" | "Core" | "Project" | "EducationOffering" | "Member";
  workspaceId: string | null;
  parentPageId: string | null;
  createdById: string | null;
  partnerVisible: boolean;
  profileVisible: boolean;
  labListing: string;
  linkAccess: string;
  linkPermission: string;
  scopeKind: string | null;
  scopeGroupId: string | null;
  scopePermission: string | null;
};

type FileRow = {
  id: string;
  title: string;
  archivedAt: Date | null;
  projectId: string | null;
  workspaceType: string | null;
  workspaceId: string | null;
  folderPageId: string | null;
  linkAccess: string | null;
  linkPermission: string | null;
};

const PAGE_SELECT = {
  id: true,
  title: true,
  archivedAt: true,
  kind: true,
  workspaceType: true,
  workspaceId: true,
  parentPageId: true,
  createdById: true,
  partnerVisible: true,
  profileVisible: true,
  labListing: true,
  linkAccess: true,
  linkPermission: true,
  scopeKind: true,
  scopeGroupId: true,
  scopePermission: true,
} as const;

const FILE_SELECT = {
  id: true,
  title: true,
  archivedAt: true,
  projectId: true,
  workspaceType: true,
  workspaceId: true,
  folderPageId: true,
  linkAccess: true,
  linkPermission: true,
} as const;

const driveOfPage = (p: Pick<PageRow, "workspaceType" | "workspaceId">) =>
  p.workspaceType === "Member"
    ? "mine"
    : p.workspaceType === "Lab"
      ? "lab"
      : p.workspaceType === "Core"
        ? "core"
        : p.workspaceType === "Project"
        ? `project:${p.workspaceId}`
        : `education:${p.workspaceId}`;

const driveOfFile = (f: Pick<FileRow, "projectId" | "workspaceType" | "workspaceId">) =>
  f.projectId
    ? `project:${f.projectId}`
    : f.workspaceType === "Member"
      ? "mine"
      : f.workspaceType === "Project"
        ? `project:${f.workspaceId}`
        : f.workspaceType === "EducationOffering"
          ? `education:${f.workspaceId}`
          : f.workspaceType === "Core"
            ? "core"
            : "lab";

function pageWhereForDrive(userId: string, drive: string | null | undefined): Prisma.PageWhereInput {
  const own: Prisma.PageWhereInput = { OR: [{ workspaceType: { not: "Member" } }, { workspaceId: userId }] };
  if (!drive) return own;
  if (drive === "mine") return { workspaceType: "Member", workspaceId: userId };
  if (drive === "lab") return { workspaceType: "Lab" };
  if (drive === "core") return { workspaceType: "Core" };
  if (drive === "projects") return { workspaceType: "Project" };
  if (drive === "education") return { workspaceType: "EducationOffering" };
  if (drive.startsWith("project:")) return { workspaceType: "Project", workspaceId: drive.slice("project:".length) };
  if (drive.startsWith("education:")) return { workspaceType: "EducationOffering", workspaceId: drive.slice("education:".length) };
  return { id: { in: [] } };
}

function fileWhereForDrive(userId: string, drive: string | null | undefined): Prisma.ProjectFileWhereInput {
  const own: Prisma.ProjectFileWhereInput = {
    OR: [{ workspaceType: null }, { workspaceType: { not: "Member" } }, { workspaceId: userId }],
  };
  if (!drive) return own;
  if (drive === "mine") return { workspaceType: "Member", workspaceId: userId };
  if (drive === "lab") return { projectId: null, OR: [{ workspaceType: null }, { workspaceType: "Lab" }] };
  if (drive === "core") return { projectId: null, workspaceType: "Core" };
  if (drive === "projects") return { OR: [{ workspaceType: "Project" }, { projectId: { not: null } }] };
  if (drive === "education") return { workspaceType: "EducationOffering" };
  if (drive.startsWith("project:")) {
    const id = drive.slice("project:".length);
    return { OR: [{ projectId: id }, { workspaceType: "Project", workspaceId: id }] };
  }
  if (drive.startsWith("education:")) return { workspaceType: "EducationOffering", workspaceId: drive.slice("education:".length) };
  return { id: { in: [] } };
}

const together = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) < TOGETHER_MS;

// Access is checked in JS, so a page of results is built by scanning batches
// and keeping what the viewer may use. When the scan cap is hit first, the
// cursor comes from the last row scanned so paging continues past long runs
// of rows the viewer cannot use.
async function scanKept<T extends { id: string; archivedAt: Date | null }>(
  startCursor: string | null,
  limit: number,
  fetchBatch: (cursor: KeysetCursor | null) => Promise<T[]>,
  keep: (rows: T[]) => Promise<T[]>,
): Promise<{ items: T[]; nextCursor: string | null }> {
  if (startCursor === CURSOR_DONE) return { items: [], nextCursor: null };
  let cursor = decodeCursor(startCursor);
  const kept: T[] = [];
  let lastScanned: T | undefined;
  let exhausted = false;
  for (let i = 0; i < TRASH_MAX_BATCHES && kept.length < limit; i++) {
    const rows = await fetchBatch(cursor);
    exhausted = rows.length < TRASH_BATCH_SIZE;
    if (rows.length > 0) {
      kept.push(...(await keep(rows)));
      lastScanned = rows[rows.length - 1];
      cursor = { at: lastScanned.archivedAt!.toISOString(), id: lastScanned.id };
    }
    if (exhausted) break;
  }
  const items = kept.slice(0, limit);
  const last = items[items.length - 1];
  if (kept.length > limit && last) {
    return { items, nextCursor: encodeCursor({ at: last.archivedAt!.toISOString(), id: last.id }) };
  }
  if (exhausted || !lastScanned) return { items, nextCursor: null };
  return { items, nextCursor: encodeCursor({ at: lastScanned.archivedAt!.toISOString(), id: lastScanned.id }) };
}

/** Pages the viewer may restore or delete for good: edit access (a form: manage access), the one capability table. */
async function editablePageIds(userId: string, rows: PageRow[], request?: Request): Promise<Set<string>> {
  const forms = rows.filter((r) => r.kind === "Form");
  const pages = rows.filter((r) => r.kind !== "Form");
  const access = await getPageAccessBulk(userId, pages as never, request, { includeArchived: true, withSources: true });
  const hasAlumniView = pages.some((p) => p.workspaceType === "Lab" || p.workspaceType === "Core") ? (await getUserRoles(userId, request)).hasAlumniView : false;
  const projectEditor = new Map<string, Promise<boolean>>();
  const editable = new Set<string>();
  await Promise.all(
    pages.map(async (page) => {
      if (page.workspaceType === "Member" && page.workspaceId === userId) {
        editable.add(page.id);
        return;
      }
      const result = access.get(page.id) ?? { canView: false, canEdit: false };
      const projectCanEdit = await projectEditorUpgrade(userId, page, result, request, projectEditor);
      const caps = itemCapabilities({
        access: projectCanEdit ? { ...result, canView: true, canEdit: true } : result,
        workspaceType: page.workspaceType,
        hasAlumniView,
        canManageSharing: false,
      });
      if (caps.edit) editable.add(page.id);
    }),
  );
  if (forms.length > 0) {
    const { canManageFormPlacement } = await formAccess();
    await Promise.all(
      forms.map(async (form) => {
        if (await canManageFormPlacement(userId, form.id, request)) editable.add(form.id);
      }),
    );
  }
  return editable;
}

async function trashedRoots<T extends { archivedAt: Date | null }>(
  rows: T[],
  parentOf: (row: T) => string | null,
): Promise<T[]> {
  const parentIds = [...new Set(rows.flatMap((r) => parentOf(r) ?? []))];
  const parents = parentIds.length
    ? await prisma.page.findMany({ where: { id: { in: parentIds }, archivedAt: { not: null } }, select: { id: true, archivedAt: true } })
    : [];
  const parentAt = new Map(parents.map((p) => [p.id, p.archivedAt!]));
  return rows.filter((row) => {
    const parent = parentOf(row);
    const at = parent ? parentAt.get(parent) : undefined;
    return !(at && together(at, row.archivedAt!));
  });
}

/** How many items came back-with each trashed folder or notebook: its subtree, trashed in the same moment. */
async function insideCounts(pages: PageRow[]): Promise<Map<string, number>> {
  const containers = pages.filter((p) => p.kind === "Folder" || p.kind === "Notebook");
  const counts = new Map<string, number>();
  if (containers.length === 0) return counts;
  const ats = [...new Set(containers.map((p) => p.archivedAt!.getTime()))].map((t) => new Date(t));
  const [pageGroups, fileGroups] = await Promise.all([
    prisma.page.groupBy({
      by: ["archivedAt", "workspaceType", "workspaceId"],
      where: { archivedAt: { in: ats }, parentPageId: { not: null } },
      _count: { _all: true },
    }),
    prisma.projectFile.groupBy({
      by: ["archivedAt", "workspaceType", "workspaceId", "projectId"],
      where: { archivedAt: { in: ats }, folderPageId: { not: null } },
      _count: { _all: true },
    }),
  ]);
  for (const page of containers) {
    const at = page.archivedAt!.getTime();
    let n = 0;
    for (const g of pageGroups) {
      if (g.archivedAt?.getTime() === at && g.workspaceType === page.workspaceType && g.workspaceId === page.workspaceId) n += g._count._all;
    }
    for (const g of fileGroups) {
      if (g.archivedAt?.getTime() !== at) continue;
      const sameDrive = g.projectId
        ? page.workspaceType === "Project" && g.projectId === page.workspaceId
        : g.workspaceType === page.workspaceType && g.workspaceId === page.workspaceId;
      if (sameDrive) n += g._count._all;
    }
    counts.set(page.id, n);
  }
  return counts;
}

async function spaceNames(items: TrashItem[]): Promise<Map<string, string>> {
  const idsOf = (kind: string) => [
    ...new Set(items.flatMap((i) => (i.drive?.startsWith(`${kind}:`) ? [i.drive.slice(kind.length + 1)] : []))),
  ];
  const [projectIds, offeringIds] = [idsOf("project"), idsOf("education")];
  const [projects, offerings] = await Promise.all([
    projectIds.length ? prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true } }) : [],
    offeringIds.length ? prisma.educationOffering.findMany({ where: { id: { in: offeringIds } }, select: { id: true, title: true } }) : [],
  ]);
  return new Map([
    ...projects.map((p) => [`project:${p.id}`, p.name] as const),
    ...offerings.map((o) => [`education:${o.id}`, o.title] as const),
  ]);
}

const typeOfPage = (kind: string): TrashItemType => (kind === "Folder" ? "folder" : kind === "Form" ? "form" : "doc");

export type TrashListArgs = {
  userId: string;
  request?: Request;
  /** One drive: `mine`, `lab`, `projects`, `education`, `project:<id>` or `education:<id>`. */
  drive?: TrashDriveFilter | null;
  cursor?: string | null;
  limit?: number;
};

/**
 * What the viewer can put back: top-level trashed items they may edit, newest
 * first, with everything trashed together folded under its folder. The same
 * list, bounds and rules for the Drive's Trash panel and the MCP tools.
 */
export async function listTrash({
  userId,
  request,
  drive,
  cursor,
  limit = TRASH_PAGE_SIZE,
}: TrashListArgs): Promise<{ items: TrashItem[]; nextCursor: string | null }> {
  const [pageCursor, fileCursor] = splitPairCursor(cursor ?? null);
  const pageScan = await scanKept<PageRow>(
    pageCursor,
    limit,
    (at) =>
      prisma.page.findMany({
        where: {
          AND: [
            { archivedAt: { not: null }, kind: { in: DRIVE_PAGE_KINDS } },
            pageWhereForDrive(userId, drive),
            keysetAfter("archivedAt", at),
          ],
        },
        select: PAGE_SELECT,
        orderBy: [{ archivedAt: "desc" }, { id: "desc" }],
        take: TRASH_BATCH_SIZE,
      }) as Promise<PageRow[]>,
    async (rows) => {
      const roots = await trashedRoots(rows, (r) => r.parentPageId);
      const editable = await editablePageIds(userId, roots, request);
      return roots.filter((r) => editable.has(r.id));
    },
  );
  const fileScan = await scanKept<FileRow>(
    fileCursor,
    limit,
    (at) =>
      prisma.projectFile.findMany({
        where: { AND: [{ archivedAt: { not: null } }, fileWhereForDrive(userId, drive), keysetAfter("archivedAt", at)] },
        select: FILE_SELECT,
        orderBy: [{ archivedAt: "desc" }, { id: "desc" }],
        take: TRASH_BATCH_SIZE,
      }),
    async (rows) => {
      const roots = await trashedRoots(rows, (r) => r.folderPageId);
      const allowed = await Promise.all(roots.map((f) => canEditFile(userId, f, request)));
      return roots.filter((_, i) => allowed[i]);
    },
  );

  const inside = await insideCounts(pageScan.items);
  const items: TrashItem[] = [
    ...pageScan.items.map((p) => ({
      id: p.id,
      type: typeOfPage(p.kind),
      title: p.title ?? "",
      parentFolderId: p.parentPageId,
      archivedAt: p.archivedAt!.toISOString(),
      inside: inside.get(p.id) ?? 0,
      drive: driveOfPage(p),
    })),
    ...fileScan.items.map((f) => ({
      id: f.id,
      type: "file" as const,
      title: f.title,
      parentFolderId: f.folderPageId,
      archivedAt: f.archivedAt!.toISOString(),
      inside: 0,
      drive: driveOfFile(f),
    })),
  ]
    .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt) || b.id.localeCompare(a.id))
    .slice(0, limit);
  const names = await spaceNames(items);

  return { items: items.map((item) => ({ ...item, driveName: names.get(item.drive!) })), nextCursor: joinPairCursor(pageScan.nextCursor, fileScan.nextCursor) };
}

const refOf = (type: TrashItemType, id: string): DriveItemRef => ({ type: type === "file" ? "file" : "page", id });

/** Puts an item back from the trash with everything trashed with it. */
export function restoreTrashed(args: { userId: string; request?: Request; via?: "mcp"; type: TrashItemType; id: string }): Promise<RestoreResult> {
  return restoreItem({ item: refOf(args.type, args.id), userId: args.userId, request: args.request, via: args.via });
}

export type PurgeOutcome = { ok: true; items: number } | { ok: false; status: number; error: string };

const fail = (status: number, error: string): PurgeOutcome => ({ ok: false, status, error });

/** Deletes an item that is in the trash for good, with everything inside it. The caller has already checked access. */
async function purgeTrashedRow(args: {
  userId: string;
  request?: Request;
  via?: "mcp";
  type: TrashItemType;
  id: string;
}): Promise<PurgeOutcome> {
  const { userId, request, via, type, id } = args;
  if (type === "file") {
    await purgeFile({ fileId: id, actorId: userId, request, via });
    return { ok: true, items: 1 };
  }
  if (type === "form") {
    const blockers = await (await formUsages()).formDeletionBlockers(id);
    if (blockers.length > 0) return fail(409, `This form is in use: ${blockers.join("; ")}. Remove those bindings first.`);
    const title = (await prisma.page.findUnique({ where: { id }, select: { title: true } }))?.title ?? null;
    await (await formWrites()).deleteForm(id, userId, { request });
    await logAuditEvent({ action: "drive.trash.purge", userId, targetId: id, metadata: { type: "form", title }, request });
    return { ok: true, items: 1 };
  }
  const out: PurgeSubtreeResult = await purgePageSubtree({ pageId: id, actorId: userId, request, via });
  return out.ok ? { ok: true, items: out.pages + out.files } : fail(out.status, out.error);
}

/** Deletes one trashed item for good if the viewer may edit it: a folder takes what was trashed with it. */
export async function purgeTrashed(args: {
  userId: string;
  request?: Request;
  via?: "mcp";
  type: TrashItemType;
  id: string;
}): Promise<PurgeOutcome> {
  const { userId, request, type, id } = args;
  if (type === "file") {
    const file = await prisma.projectFile.findUnique({ where: { id }, select: FILE_SELECT });
    if (!file) return fail(404, "Not found");
    if (!(await canEditFile(userId, file, request))) return fail(403, "Forbidden");
    if (file.archivedAt === null) return fail(400, NOT_IN_TRASH);
    return purgeTrashedRow(args);
  }
  const page = await prisma.page.findUnique({ where: { id }, select: PAGE_SELECT });
  if (!page) return fail(404, "Not found");
  const editable = await editablePageIds(userId, [page as PageRow], request);
  if (!editable.has(id)) return fail(403, "Forbidden");
  if (page.archivedAt === null) return fail(400, NOT_IN_TRASH);
  return purgeTrashedRow(args);
}

export const NOT_IN_TRASH = "Only items in the trash can be deleted for good. Trash it first.";

export type EmptyTrashResult = {
  /** Top-level items deleted. */
  purged: number;
  /** Everything deleted, counting what was inside folders. */
  items: number;
  /** Top-level items left because something blocks them, with the first reason. */
  skipped: number;
  reason: string | null;
  /** More is in the trash than one pass handles; run it again. */
  more: boolean;
};

/** Deletes for good what the viewer can purge, in one drive or everywhere, up to a fixed number of items per pass. */
export async function emptyTrash({
  userId,
  request,
  drive,
  via,
}: {
  userId: string;
  request?: Request;
  drive?: TrashDriveFilter | null;
  via?: "mcp";
}): Promise<EmptyTrashResult> {
  const result: EmptyTrashResult = { purged: 0, items: 0, skipped: 0, reason: null, more: false };
  let cursor: string | null = null;
  do {
    const listed = await listTrash({ userId, request, drive, cursor, limit: EMPTY_TRASH_MAX_ROWS });
    for (const row of listed.items) {
      if (result.purged + result.skipped >= EMPTY_TRASH_MAX_ROWS) {
        result.more = true;
        return result;
      }
      const out = await purgeTrashedRow({ userId, request, via, type: row.type, id: row.id });
      if (out.ok) {
        result.purged += 1;
        result.items += out.items;
      } else {
        result.skipped += 1;
        result.reason ??= out.error;
      }
    }
    cursor = listed.nextCursor;
    if (cursor && result.purged + result.skipped >= EMPTY_TRASH_MAX_ROWS) {
      result.more = true;
      return result;
    }
  } while (cursor);
  return result;
}
