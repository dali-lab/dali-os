// Unified Drive tree data layer — Wave 3 (partial) of the drive-consolidation
// feature flag work. This module is behind the flag; callers must gate.
//
// Provides a single `loadDriveScope` function that returns every item a viewer
// can see in a given scope (Lab or a specific project) normalised to a
// `DriveItem` discriminated union — folders, docs, files, and forms all share
// the same shape so the tree UI can treat them uniformly.
//
// ACCESS GUARANTEE: this loader NEVER widens access relative to the pre-unified
// surfaces. It enforces the exact same per-type visibility rules that existed
// before the Drive unification:
//   • Folders / docs: filtered through the existing `getPageAccess` ancestry
//     logic (or the equivalent workspace-scoped query used by the docs hub).
//   • Files:          only visible if the viewer can already see that project's
//     docs — we reuse the project-id list derived from the same project query
//     the docs hub uses, so a file in project X is visible iff the viewer is
//     Core or staffed on project X.
//   • Forms:          Pages (kind Form), filtered by page access like docs.

import { versionContentType } from "~/lib/file-type";
import { prisma } from "~/lib/db.server";
import { cycleLabel } from "~/lib/terms.shared";
import { pageOpenHref } from "~/drive/lib/page-href";
import { getPageAccess, getPageAccessBulk, governingScopeMap, layerRowsById, PAGE_ACCESS_SELECT, type AncestorRow } from "~/lib/pageAccess.server";
import { canViewFile } from "~/lib/fileAccess.server";
import { isCore, isProjectMember, getUserRoles } from "~/lib/roles";
import { isOfferingInstructor } from "~/lib/offering-manager.server";
import { offeringSpaceState, projectSpaceState } from "~/lib/space-access.server";
import { summarizeAudience } from "~/drive/lib/page-audience.server";
import type { Audience } from "~/drive/lib/page-audience";
import type { DriveItemTag } from "~/drive/lib/drive-tags";
import { toCan, withCanById, withFileCan, FULL_CAN, NO_CAN, type DriveItemCan } from "~/drive/lib/item-can";
import { itemCapabilities } from "~/lib/item-capabilities";
import type { PageKind, Prisma } from "~/generated/prisma/client";

/** Every page kind a Drive listing (and the Trash) surfaces. */
export const DRIVE_PAGE_KINDS: PageKind[] = ["Folder", "FreeForm", "Structured", "Whiteboard", "Notebook", "Form", "Slides"];

/** Notebook tabs are the notebook's contents, not Drive items: a Drive tree never lists them. */
const NOT_A_NOTEBOOK_TAB = { parent: { kind: "Notebook" } } as const;

/** Rows minus the tabs of a notebook that is itself among them. */
function withoutNotebookTabs<T extends { id: string; kind: PageKind; parentPageId: string | null }>(rows: T[]): T[] {
  const notebooks = new Set(rows.filter((r) => r.kind === "Notebook").map((r) => r.id));
  return notebooks.size === 0 ? rows : rows.filter((r) => !r.parentPageId || !notebooks.has(r.parentPageId));
}

/** Fill `tabCount` on each notebook with one grouped count, since the tabs are not loaded. */
export async function withNotebookTabCounts(items: DriveItem[]): Promise<DriveItem[]> {
  const notebookIds = items.filter((i) => i.type === "doc" && i.isNotebook).map((i) => i.id);
  if (notebookIds.length === 0) return items;
  const counts = await prisma.page.groupBy({
    by: ["parentPageId"],
    where: { parentPageId: { in: notebookIds }, archivedAt: null },
    _count: { _all: true },
  });
  const byNotebook = new Map(counts.map((c) => [c.parentPageId, c._count._all]));
  return items.map((i) => (i.type === "doc" && i.isNotebook ? { ...i, tabCount: byNotebook.get(i.id) ?? 0 } : i));
}

/** The tag relation both Drive page loaders select: live tags only, one include per page query. */
const PAGE_TAGS_SELECT = {
  where: { tag: { archivedAt: null } },
  select: { tag: { select: { id: true, label: true, color: true } } },
} as const;

function tagsOf(row: { tags?: { tag: DriveItemTag }[] }): DriveItemTag[] {
  return (row.tags ?? []).map((t) => t.tag).sort((a, b) => a.label.localeCompare(b.label));
}

// ── Types ─────────────────────────────────────────────────────────────────────

/** Scope definition: `{ kind: "Lab" }` for the lab-wide tree;
 *  `{ kind: "Project", projectId: string }` for a single project;
 *  `{ kind: "Member" }` for the viewer's own private drive (personal notes);
 *  `{ kind: "EducationOffering", offeringId: string }` for one offering's workspace. */
export type DriveScope =
  | { kind: "Lab" }
  | { kind: "Core" }
  | { kind: "Project"; projectId: string }
  | { kind: "Member" }
  | { kind: "EducationOffering"; offeringId: string };

/** Normalised item shape used by the unified tree UI. */
type DriveItemShape =
  | {
      type: "folder";
      id: string;
      title: string;
      /** `parentPageId` for pages, null when top-level. */
      parentFolderId: string | null;
      iconEmoji: string | null;
      /** The folder's `FolderType` (Meetings, Agreements, ...); null for a plain folder. */
      folderType?: string | null;
      /** A project or offering row the Projects and Education spaces draw; shown as a system folder. */
      system?: boolean;
      /** Live items directly inside, counted over the items the viewer can see. */
      itemCount?: number;
      updatedAt: Date;
      href: string;
      /** File size in bytes (files only; null elsewhere). Drives the Size column. */
      sizeBytes?: number | null;
      /** Whether the viewer has favorited this item (pages only). */
      favorited?: boolean;
      /**
       * Signal ②: process that owns or binds this item (derived at load time in
       * Wave 2 — e.g. "Hiring 26F", "Confidentiality"). Unpopulated in Wave 0.
       */
      linkedProcess?: { label: string; href: string } | null;
      /**
       * Whether this page is shared with the project's partner org(s).
       * Only populated in project-scoped Drive loads; null/undefined elsewhere.
       */
      partnerVisible?: boolean | null;
      /** Who can see this item. Pages carry their own; files take their folder's. */
      audience?: Audience;
      /** Live tags on this page, by label. */
      tags?: DriveItemTag[];
    }
  | {
      type: "doc";
      /** True when the underlying Page.kind is Whiteboard — drives the Drive
       *  icon and the /whiteboard/:id open href (vs the /documents/:id editor). */
      isWhiteboard?: boolean;
      /** True when the underlying Page.kind is Slides: the deck icon and the /slides/:id open href. */
      isSlides?: boolean;
      /** True when the underlying Page.kind is Notebook (a run of meeting notes shown as tabs). */
      isNotebook?: boolean;
      /** Live tabs (child pages) of a Notebook. */
      tabCount?: number;
      id: string;
      title: string;
      parentFolderId: string | null;
      iconEmoji: string | null;
      updatedAt: Date;
      href: string;
      /** "Shared with me" space only: who granted the viewer access. */
      sharedBy?: { name: string } | null;
      /** "Shared with me" space only: when the share was made. */
      sharedAt?: Date;
      /** "Shared with me" space only: the viewer reaches this page by a named share. */
      sharedWithMe?: boolean;
      /** "Shared with me" space only: the viewer granted a named share on this page. */
      sharedByMe?: boolean;
      /** File size in bytes (files only; null elsewhere). Drives the Size column. */
      sizeBytes?: number | null;
      /** Whether the viewer has favorited this item (pages only). */
      favorited?: boolean;
      /**
       * Signal ②: process that owns or binds this item (derived at load time in
       * Wave 2 — e.g. "Hiring 26F", "Confidentiality"). Unpopulated in Wave 0.
       */
      linkedProcess?: { label: string; href: string } | null;
      /**
       * Whether this page is shared with the project's partner org(s).
       * Only populated in project-scoped Drive loads; null/undefined elsewhere.
       */
      partnerVisible?: boolean | null;
      /** Who can see this item. Pages carry their own; files take their folder's. */
      audience?: Audience;
      /** Live tags on this page, by label. */
      tags?: DriveItemTag[];
    }
  | {
      type: "file";
      id: string;
      title: string;
      /** `folderPageId` — null when unplaced. */
      parentFolderId: string | null;
      iconEmoji: null; // files have no emoji; callers use a fixed icon
      updatedAt: Date;
      href: string;
      /** "Shared with me" space only: who granted the viewer access. */
      sharedBy?: { name: string } | null;
      /** "Shared with me" space only: when the share was made. */
      sharedAt?: Date;
      /** "Shared with me" space only: the viewer reaches this file by a named share. */
      sharedWithMe?: boolean;
      /** "Shared with me" space only: the viewer granted a named share on this file. */
      sharedByMe?: boolean;
      /** File size in bytes (files only; null elsewhere). Drives the Size column. */
      sizeBytes?: number | null;
      /** Whether the viewer has favorited this item (pages only). */
      favorited?: boolean;
      /**
       * Signal ②: process that owns or binds this item (derived at load time in
       * Wave 2 — e.g. "Hiring 26F", "Confidentiality"). Unpopulated in Wave 0.
       */
      linkedProcess?: { label: string; href: string } | null;
      /**
       * Whether this file is shared with the project's partner org(s).
       * Only populated in project-scoped Drive loads; null/undefined elsewhere.
       */
      partnerVisible?: boolean | null;
      /** Who can see this item. Pages carry their own; files take their folder's. */
      audience?: Audience;
      /** The current version's stored content type, which decides whether Quick Look can show it. */
      contentType?: string | null;
    }
  | {
      type: "form";
      id: string;
      title: string;
      /** `folderPageId` — null when unplaced. */
      parentFolderId: string | null;
      iconEmoji: string | null;
      updatedAt: Date;
      href: string;
      /** File size in bytes (files only; null elsewhere). Drives the Size column. */
      sizeBytes?: number | null;
      /** Whether the viewer has favorited this item (pages only). */
      favorited?: boolean;
      /**
       * Signal ②: process that owns or binds this item (derived at load time in
       * Wave 2 — e.g. "Hiring 26F", "Confidentiality"). Unpopulated in Wave 0.
       */
      linkedProcess?: { label: string; href: string } | null;
      /** Who can fill this form, from the page's general access. */
      audience?: Audience;
      /** Live tags on the form's page, by label. */
      tags?: DriveItemTag[];
      /** Whether this form is shared with the project's partner org(s). */
      partnerVisible?: boolean | null;
    }
  | {
      type: "agreement";
      id: string;
      title: string;
      /** `folderPageId` — null when unplaced (renders at Lab top level). */
      parentFolderId: string | null;
      iconEmoji: null;
      updatedAt: Date;
      href: string;
      /** File size in bytes (files only; null elsewhere). Drives the Size column. */
      sizeBytes?: number | null;
      /** Whether the viewer has favorited this item (pages only). */
      favorited?: boolean;
      /**
       * Signal ②: process that owns or binds this item (derived at load time in
       * Wave 2 — e.g. "Hiring 26F", "Confidentiality"). Unpopulated in Wave 0.
       */
      linkedProcess?: { label: string; href: string } | null;
    }
  | {
      type: "rubric";
      id: string;
      title: string;
      /** `folderPageId` — null when unplaced. */
      parentFolderId: string | null;
      iconEmoji: null; // rubrics have no emoji; callers use a fixed icon
      updatedAt: Date;
      href: string;
      /** File size in bytes (files only; null elsewhere). Drives the Size column. */
      sizeBytes?: number | null;
      /** Whether the viewer has favorited this item (pages only). */
      favorited?: boolean;
      /**
       * Signal ②: process that owns or binds this item (derived at load time in
       * Wave 2 — e.g. "Hiring 26F", "Confidentiality"). Unpopulated in Wave 0.
       */
      linkedProcess?: { label: string; href: string } | null;
    };

/** `can` is what the viewer may do to this item, computed with the listing. */
export type DriveItem = DriveItemShape & { can?: DriveItemCan; ownerName?: string | null };

// ── Internal helpers ──────────────────────────────────────────────────────────

/**
 * Drop the rows a limited folder hides from this viewer. Only a limit can hide
 * a row in a project or offering drive, so with none the rows pass through
 * without a query, unless `always` asks for the viewer's own access to each row.
 */
async function filterScoped<T extends { id: string; scopeKind?: unknown }>(
  rows: T[],
  userSub: string,
  request?: Request,
  known?: Parameters<typeof getPageAccessBulk>[4],
  always = false,
): Promise<{ rows: T[]; access: Awaited<ReturnType<typeof getPageAccessBulk>> | null }> {
  if (!always && !rows.some((r) => r.scopeKind != null)) return { rows, access: null };
  const access = await getPageAccessBulk(
    userSub,
    rows as unknown as Parameters<typeof getPageAccessBulk>[1],
    request,
    { withSources: true },
    known,
  );
  return { rows: rows.filter((r) => access.get(r.id)?.canView), access };
}

type AudienceRow = Parameters<typeof summarizeAudience>[1][number];

/** Audience for every row the viewer can see, from the rows already in hand. */
function audiencesFor(
  userSub: string,
  visible: AudienceRow[],
  governing: ReadonlyMap<string, AncestorRow | null>,
  canManage: (row: AudienceRow) => boolean,
) {
  const byId = new Map(visible.map((r) => [r.id, r]));
  return summarizeAudience(userSub, visible, {
    governingByPageId: governing,
    canManageSharing: (id) => {
      const row = byId.get(id);
      return !!row && canManage(row);
    },
  });
}

/**
 * Files follow their folder's access (see canViewFile), so they show the
 * folder's audience, pointed at that folder. A file in no folder is open to
 * every lab member, which is what the summary says. A named share list belongs
 * to the folder, so the file does not repeat it.
 */
function withFileAudience(items: DriveItem[], looseEdit: boolean): DriveItem[] {
  const folders = new Map<string, Extract<DriveItem, { type: "folder" }>>();
  for (const item of items) if (item.type === "folder") folders.set(item.id, item);
  const loose: Audience = {
    kind: "lab",
    label: "Everyone in the lab",
    permission: looseEdit ? "Edit" : "View",
  };
  return items.map((item) => {
    if (item.type !== "file") return item;
    if (!item.parentFolderId) return { ...item, audience: loose };
    const folder = folders.get(item.parentFolderId);
    if (!folder?.audience) return item;
    const { people: _people, count: _count, canManage: _canManage, ...inherited } = folder.audience;
    return {
      ...item,
      audience: { ...inherited, inheritedFrom: { id: folder.id, title: folder.title } },
    };
  });
}

type FormPageRow = PageItemRow;
type LinkedProcessMap = Map<string, { label: string; href: string }>;

export function formRowToDriveItem(
  row: FormPageRow,
  parentFolderId: string | null,
  audience: Audience | undefined,
  linkedProcessMap: LinkedProcessMap | undefined,
): Extract<DriveItem, { type: "form" }> {
  return {
    type: "form",
    id: row.id,
    title: row.title,
    parentFolderId,
    iconEmoji: row.iconEmoji,
    updatedAt: row.updatedAt,
    href: `/forms/edit/${row.id}`,
    audience,
    tags: tagsOf(row),
    partnerVisible: row.partnerVisible,
    linkedProcess: linkedProcessMap?.get(row.id) ?? null,
  };
}

/**
 * A Form is just another Page, so it has already been through the same
 * visibility filter as its siblings.
 * Splits the visible rows into the non-form rows and the placed forms, each
 * hanging off its own parent folder (a dead parent is lifted by the caller).
 */
function splitVisibleForms<T extends { id: string; parentPageId: string | null; kind: PageKind }>(
  visibleAll: T[],
): { visible: T[]; placedForms: { row: T; parentFolderId: string | null }[] } {
  return {
    visible: visibleAll.filter((row) => row.kind !== "Form"),
    placedForms: visibleAll
      .filter((row) => row.kind === "Form")
      .map((row) => ({ row, parentFolderId: row.parentPageId })),
  };
}

/**
 * The shared tail of the workspace page loaders: apply the scoped-folder filter,
 * resolve the viewer's sharing authority, then build audiences. The authority
 * check (`managerPending`) runs alongside the filter, since neither feeds the
 * other. `trailing` is the non-page rows: the forms the viewer may see.
 */
async function resolveVisibleRows<T extends ProjectPageRow>(
  rows: T[],
  userSub: string,
  request: Request | undefined,
  managerPending: Promise<boolean>,
  linkedProcessMap: LinkedProcessMap | undefined,
) {
  const governing = governingScopeMap(rows);
  const manager = await managerPending;
  const scoped = await filterScoped(rows, userSub, request, layerRowsById(rows), !manager);
  const { visible, placedForms } = splitVisibleForms(scoped.rows);
  const audiencesPending = audiencesFor(
    userSub,
    [...visible, ...placedForms.map((f) => f.row)],
    governing,
    () => manager,
  );
  const audiences = await audiencesPending;
  const forms = placedForms.map((f) =>
    formRowToDriveItem(f.row, f.parentFolderId, audiences.get(f.row.id), linkedProcessMap),
  );
  const caps = new Map<string, DriveItemCan>();
  for (const row of [...visible, ...placedForms.map((f) => f.row)]) {
    const access = scoped.access?.get(row.id);
    caps.set(
      row.id,
      toCan(
        itemCapabilities({
          access: { canView: true, canEdit: access?.canEdit ?? manager, sources: access?.sources },
          workspaceType: "Project",
          hasAlumniView: false,
          canManageSharing: audiences.get(row.id)?.canManage ?? manager,
        }),
      ),
    );
  }
  return { visible, audiences, trailing: forms, caps };
}

/** Whether the viewer may change things in a project's space: Core or the current team, and never once it has ended. */
async function projectEditor(userSub: string, projectId: string, request?: Request): Promise<boolean> {
  const space = await projectSpaceState(userSub, projectId, request);
  if (await isCore(userSub, request)) return true;
  if (space.archived) return false;
  return !space.earlierOnly && (await isProjectMember(userSub, projectId, request));
}

async function offeringEditor(userSub: string, offeringId: string, request?: Request): Promise<boolean> {
  if (await isCore(userSub, request)) return true;
  if ((await offeringSpaceState(userSub, offeringId, request)).archived) return false;
  return isOfferingInstructor(userSub, offeringId);
}

type TopLevelWorkspace = "Lab" | "Core";

/** Load pages (folders + docs) for the Lab or Core drive, filtering each through
 *  getPageAccess so the caller gets exactly what the viewer may view. */
async function loadLabPages(
  userSub: string,
  request: Request | undefined,
  linkedProcessMap: LinkedProcessMap | undefined,
  workspace: TopLevelWorkspace = "Lab",
): Promise<DriveItem[]> {
  const rowsQuery = prisma.page.findMany({
    where: {
      workspaceType: workspace,
      workspaceId: null,
      archivedAt: null,
      kind: { in: DRIVE_PAGE_KINDS },
      NOT: NOT_A_NOTEBOOK_TAB,
    },
    orderBy: { position: "asc" },
    select: {
      id: true,
      title: true,
      kind: true,
      parentPageId: true,
      iconEmoji: true,
      folderType: true,
      updatedAt: true,
      // Fields getPageAccess needs when passed as PageShape
      workspaceType: true,
      workspaceId: true,
      archivedAt: true,
      createdById: true,
      partnerVisible: true,
      profileVisible: true,
      labListing: true,
      linkAccess: true,
      linkPermission: true,
      scopeKind: true,
      scopeGroupId: true,
      scopePermission: true,
      tags: PAGE_TAGS_SELECT,
    },
  });
  const [rows, core, roles] = await Promise.all([rowsQuery, isCore(userSub, request), getUserRoles(userSub, request)]);

  const governing = governingScopeMap(rows);
  const accessMap = await getPageAccessBulk(userSub, rows, request, { withSources: roles.hasAlumniView }, layerRowsById(rows));

  const visibleAll = rows.filter((row) => accessMap.get(row.id)?.canView);
  const { visible, placedForms } = splitVisibleForms(visibleAll);
  const audiencesPending = audiencesFor(
    userSub,
    [...visible, ...placedForms.map((f) => f.row)],
    governing,
    (row) => core || row.createdById === userSub,
  );
  const audiences = await audiencesPending;

  const items: DriveItem[] = [];
  for (const row of visible) {
    items.push(
      row.kind === "Folder"
        ? {
            type: "folder",
            id: row.id,
            title: row.title,
            parentFolderId: row.parentPageId,
            iconEmoji: row.iconEmoji,
            folderType: row.folderType,
            tags: tagsOf(row),
            updatedAt: row.updatedAt,
            href: `/documents/${row.id}`,
            audience: audiences.get(row.id),
          }
        : {
            type: "doc",
            isWhiteboard: row.kind === "Whiteboard",
    isSlides: row.kind === "Slides",
            isNotebook: row.kind === "Notebook",
            tags: tagsOf(row),
            id: row.id,
            title: row.title,
            parentFolderId: row.parentPageId,
            iconEmoji: row.iconEmoji,
            updatedAt: row.updatedAt,
            href: pageOpenHref(row.kind, row.id),
            audience: audiences.get(row.id),
          },
    );
  }
  const forms = placedForms.map((f) =>
    formRowToDriveItem(f.row, f.parentFolderId, audiences.get(f.row.id), linkedProcessMap),
  );
  const caps = new Map<string, DriveItemCan>();
  for (const row of visibleAll) {
    const access = accessMap.get(row.id);
    if (!access) continue;
    caps.set(
      row.id,
      toCan(
        itemCapabilities({
          access,
          workspaceType: workspace,
          hasAlumniView: roles.hasAlumniView,
          canManageSharing: audiences.get(row.id)?.canManage ?? false,
        }),
      ),
    );
  }
  return withCanById([...items, ...forms], caps);
}

/** Load pages for a project-scope drive. Project membership (Core or staffed)
 *  already gates the project query upstream, and every page in a visible
 *  project is viewable by project members — so the per-page getPageAccess walk
 *  is skipped unless the workspace actually contains an explicitly scoped
 *  folder. Someone can scope a project folder to "Only people you add" from
 *  the Share dialog, and without the check the Drive kept listing its contents
 *  to the whole team even though the folder itself denies them. A workspace
 *  with no scoped folder (the common case) pays one cheap existence query and
 *  behaves exactly as before. */
/**
 * Select shape for `loadProjectPages`, exported so the project route loader
 * can widen its own Stage 2 `pageRows` query (by spreading this object) and
 * pass the result back in as `preloaded` — one query instead of two for the
 * same project on every project page load.
 */
export const PROJECT_PAGE_SELECT = {
  id: true,
  title: true,
  kind: true,
  parentPageId: true,
  iconEmoji: true,
  folderType: true,
  updatedAt: true,
  partnerVisible: true,
  // Only read by the scoped branch below; cheap to carry either way, and it
  // saves getPageAccessBulk re-fetching every row.
  workspaceType: true,
  workspaceId: true,
  archivedAt: true,
  createdById: true,
  profileVisible: true,
  labListing: true,
  linkAccess: true,
  linkPermission: true,
  scopeKind: true,
  scopeGroupId: true,
  scopePermission: true,
  tags: PAGE_TAGS_SELECT,
} as const;

export type ProjectPageRow = Prisma.PageGetPayload<{ select: typeof PROJECT_PAGE_SELECT }>;

export type PageItemRow = Pick<
  ProjectPageRow,
  "id" | "title" | "kind" | "parentPageId" | "iconEmoji" | "folderType" | "updatedAt" | "partnerVisible"
> & { tags?: Parameters<typeof tagsOf>[0]["tags"] };

/** The folder or doc DriveItem for a Page row. */
export function pageRowToDriveItem(
  row: PageItemRow,
  audience?: Audience,
): Extract<DriveItem, { type: "folder" | "doc" }> {
  if (row.kind === "Folder") {
    return {
      type: "folder",
      id: row.id,
      title: row.title,
      parentFolderId: row.parentPageId,
      iconEmoji: row.iconEmoji,
      folderType: row.folderType,
      tags: tagsOf(row),
      updatedAt: row.updatedAt,
      href: `/documents/${row.id}`,
      partnerVisible: row.partnerVisible,
      audience,
    };
  }
  return {
    type: "doc",
    isWhiteboard: row.kind === "Whiteboard",
    isSlides: row.kind === "Slides",
    isNotebook: row.kind === "Notebook",
    tags: tagsOf(row),
    id: row.id,
    title: row.title,
    parentFolderId: row.parentPageId,
    iconEmoji: row.iconEmoji,
    updatedAt: row.updatedAt,
    href: pageOpenHref(row.kind, row.id),
    partnerVisible: row.partnerVisible,
    audience,
  };
}

async function loadProjectPages(
  projectId: string,
  userSub: string,
  request: Request | undefined,
  preloaded: ProjectPageRow[] | undefined,
  linkedProcessMap: LinkedProcessMap | undefined,
): Promise<DriveItem[]> {
  const rows = withoutNotebookTabs(
    preloaded ??
    (await prisma.page.findMany({
      where: {
        workspaceType: "Project",
        workspaceId: projectId,
        archivedAt: null,
        kind: { in: DRIVE_PAGE_KINDS },
        NOT: NOT_A_NOTEBOOK_TAB,
      },
      orderBy: { position: "asc" },
      select: PROJECT_PAGE_SELECT,
    })),
  );

  const { visible, audiences, trailing, caps } = await resolveVisibleRows(
    rows,
    userSub,
    request,
    projectEditor(userSub, projectId, request),
    linkedProcessMap,
  );

  const pageItems = visible.map((row) => pageRowToDriveItem(row, audiences.get(row.id)));
  return withCanById([...pageItems, ...trailing], caps);
}

/** Load pages (folders + docs) for a single EducationOffering workspace.
 *  Access is inherited from offering membership: the caller must already have
 *  verified the viewer is enrolled/instructor/Core before calling this. Every
 *  page in a visible offering is viewable by that audience — mirrors the project
 *  scope which trusts the upstream membership gate. */
/** Load uploaded files (ProjectFile rows) scoped to an EducationOffering. */
async function loadEducationFiles(offeringId: string): Promise<DriveItem[]> {
  const rows = await prisma.projectFile.findMany({
    where: {
      workspaceType: "EducationOffering",
      workspaceId: offeringId,
      archivedAt: null,
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      folderPageId: true,
      updatedAt: true,
      currentVersion: { select: { fileName: true, sizeBytes: true, contentType: true } },
    },
  });
  return rows.map((f) => ({
    type: "file" as const,
    id: f.id,
    title: f.title,
    parentFolderId: f.folderPageId,
    iconEmoji: null,
    updatedAt: f.updatedAt,
    href: `/documents/file/${f.id}`,
    sizeBytes: f.currentVersion?.sizeBytes ?? null,
    contentType: versionContentType(f.currentVersion),
  }));
}

async function loadEducationPages(
  offeringId: string,
  userSub: string,
  request: Request | undefined,
  linkedProcessMap: LinkedProcessMap | undefined,
): Promise<DriveItem[]> {
  const rows = await prisma.page.findMany({
    where: {
      workspaceType: "EducationOffering",
      workspaceId: offeringId,
      archivedAt: null,
      kind: { in: DRIVE_PAGE_KINDS },
      NOT: NOT_A_NOTEBOOK_TAB,
    },
    orderBy: { position: "asc" },
    select: {
      id: true,
      title: true,
      kind: true,
      parentPageId: true,
      iconEmoji: true,
      folderType: true,
      updatedAt: true,
      // See loadProjectPages: only used when the workspace holds a scoped folder.
      workspaceType: true,
      workspaceId: true,
      archivedAt: true,
      createdById: true,
      partnerVisible: true,
      profileVisible: true,
      labListing: true,
      linkAccess: true,
      linkPermission: true,
      scopeKind: true,
      scopeGroupId: true,
      scopePermission: true,
      tags: PAGE_TAGS_SELECT,
    },
  });

  const { visible, audiences, trailing, caps } = await resolveVisibleRows(
    rows,
    userSub,
    request,
    offeringEditor(userSub, offeringId, request),
    linkedProcessMap,
  );

  const pageItems = visible.map((row): DriveItem =>
    row.kind === "Folder"
      ? {
          type: "folder",
          id: row.id,
          title: row.title,
          parentFolderId: row.parentPageId,
          iconEmoji: row.iconEmoji,
          folderType: row.folderType,
          tags: tagsOf(row),
          updatedAt: row.updatedAt,
          href: `/documents/${row.id}`,
          audience: audiences.get(row.id),
        }
      : {
          type: "doc",
          isWhiteboard: row.kind === "Whiteboard",
    isSlides: row.kind === "Slides",
          isNotebook: row.kind === "Notebook",
          tags: tagsOf(row),
          id: row.id,
          title: row.title,
          parentFolderId: row.parentPageId,
          iconEmoji: row.iconEmoji,
          updatedAt: row.updatedAt,
          href: pageOpenHref(row.kind, row.id),
          audience: audiences.get(row.id),
        },
    );
  return withCanById([...pageItems, ...trailing], caps);
}

/** Load pages (folders + docs) for the viewer's own Member drive — their
 *  personal notes. Owner-only by construction: every row is workspaceId=userSub,
 *  and getPageAccess grants the owner FULL, so no per-page filtering is needed. */
async function loadMemberPages(userSub: string, request: Request | undefined): Promise<DriveItem[]> {
  const rows = await prisma.page.findMany({
    where: {
      workspaceType: "Member",
      workspaceId: userSub,
      archivedAt: null,
      kind: { in: DRIVE_PAGE_KINDS },
      NOT: NOT_A_NOTEBOOK_TAB,
    },
    orderBy: { position: "asc" },
    select: {
      id: true,
      title: true,
      kind: true,
      parentPageId: true,
      iconEmoji: true,
      folderType: true,
      updatedAt: true,
      tags: PAGE_TAGS_SELECT,
    },
  });

  const pageItems = rows.map((row): DriveItem =>
    row.kind === "Form"
      ? formRowToDriveItem({ ...row, partnerVisible: false }, row.parentPageId, undefined, undefined)
      : row.kind === "Folder"
      ? {
          type: "folder",
          id: row.id,
          title: row.title,
          parentFolderId: row.parentPageId,
          iconEmoji: row.iconEmoji,
          folderType: row.folderType,
          tags: tagsOf(row),
          updatedAt: row.updatedAt,
          href: `/documents/${row.id}`,
        }
      : {
          type: "doc",
          isWhiteboard: row.kind === "Whiteboard",
    isSlides: row.kind === "Slides",
          isNotebook: row.kind === "Notebook",
          tags: tagsOf(row),
          id: row.id,
          title: row.title,
          parentFolderId: row.parentPageId,
          iconEmoji: row.iconEmoji,
          updatedAt: row.updatedAt,
          href: pageOpenHref(row.kind, row.id),
        },
    );
  return pageItems;
}

/** Load the viewer's own My Drive files (Member workspace, owner-scoped). */
async function loadMemberFiles(userSub: string): Promise<DriveItem[]> {
  const rows = await prisma.projectFile.findMany({
    where: { workspaceType: "Member", workspaceId: userSub, archivedAt: null },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      folderPageId: true,
      updatedAt: true,
      currentVersion: { select: { fileName: true, sizeBytes: true, contentType: true } },
    },
  });
  return rows.map((f) => ({
    type: "file" as const,
    id: f.id,
    title: f.title,
    parentFolderId: f.folderPageId,
    iconEmoji: null,
    updatedAt: f.updatedAt,
    href: `/documents/file/${f.id}`,
    sizeBytes: f.currentVersion?.sizeBytes ?? null,
    contentType: versionContentType(f.currentVersion),
  }));
}

/** Load lab-scoped files. Visible to all lab members, EXCEPT files placed inside
 *  a scoped folder (e.g. Core), which are filtered to viewers with access to
 *  that folder via canViewFile — so a Core file doesn't leak to every lab member.
 *
 *  NO-WIDENING GUARANTEE: lab files → lab members only; project files →
 *  project-member set only. These two sets never cross: a lab file has a null
 *  projectId and workspaceType='Lab'; a project file has a non-null projectId
 *  and null workspaceType. The loader never returns project files in the Lab
 *  scope (loadLabFiles) nor lab files in the project scope (loadFiles). */
async function loadLabFiles(
  userSub: string,
  request?: Request,
  workspace: TopLevelWorkspace = "Lab",
): Promise<DriveItem[]> {
  const rows = await prisma.projectFile.findMany({
    where: { workspaceType: workspace, projectId: null, archivedAt: null },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      folderPageId: true,
      updatedAt: true,
      currentVersion: { select: { fileName: true, sizeBytes: true, contentType: true } },
    },
  });
  // Memoize canViewFile per distinct folderPageId: all files sharing the same
  // folderPageId see the same ancestor walk result, so we compute it once.
  const folderAccessCache = new Map<string, Promise<boolean>>();
  const canViewFolder = (folderId: string): Promise<boolean> => {
    let p = folderAccessCache.get(folderId);
    if (!p) {
      p = canViewFile(userSub, { workspaceType: workspace, workspaceId: null, folderPageId: folderId }, request);
      folderAccessCache.set(folderId, p);
    }
    return p;
  };

  const topLevelAllowed = workspace === "Lab" ? true : await isCore(userSub, request);
  const allowed = await Promise.all(
    rows.map((f) => (f.folderPageId ? canViewFolder(f.folderPageId) : topLevelAllowed)),
  );
  const out: DriveItem[] = [];
  rows.forEach((f, i) => {
    if (!allowed[i]) return;
    out.push({
      type: "file",
      id: f.id,
      title: f.title,
      parentFolderId: f.folderPageId,
      iconEmoji: null,
      updatedAt: f.updatedAt,
      href: `/documents/file/${f.id}`,
      sizeBytes: f.currentVersion?.sizeBytes ?? null,
      contentType: versionContentType(f.currentVersion),
    });
  });
  return out;
}

/** Load files for the given project IDs. Access is inherited from the project:
 *  the caller's `projectIds` list must already be scoped to projects the viewer
 *  can see (same query the docs hub uses) — EXCEPT for files sitting inside a
 *  scoped folder, which follow the folder instead, the same way loadLabFiles
 *  handles Core files. Without that, scoping a project folder to "Only people
 *  you add" hid the folder but kept listing the files inside it to the whole
 *  team. The per-file check only runs for files actually in a scoped folder. */
/**
 * Select shape for `loadFiles`, exported so the project route loader can
 * widen its own Stage 2 `fileRows` query (by spreading this object) and pass
 * the result back in as `preloaded` — same rationale as `PROJECT_PAGE_SELECT`.
 */
export const PROJECT_FILE_SELECT = {
  id: true,
  title: true,
  folderPageId: true,
  projectId: true,
  updatedAt: true,
  partnerVisible: true,
  currentVersion: { select: { fileName: true, sizeBytes: true, contentType: true } },
} as const;

export type ProjectFileRow = Prisma.ProjectFileGetPayload<{ select: typeof PROJECT_FILE_SELECT }>;

async function loadFiles(
  projectIds: string[],
  userSub: string,
  request?: Request,
  preloaded?: ProjectFileRow[],
): Promise<DriveItem[]> {
  if (projectIds.length === 0) return [];
  const rows =
    preloaded ??
    (await prisma.projectFile.findMany({
      where: { projectId: { in: projectIds }, archivedAt: null },
      orderBy: { updatedAt: "desc" },
      select: PROJECT_FILE_SELECT,
    }));

  // Memoised per folder: every file in the same folder gets the same answer,
  // and a file at the project root skips the walk entirely.
  const folderAccess = new Map<string, Promise<boolean>>();
  const allowed = await Promise.all(
    rows.map((f) => {
      if (!f.folderPageId) return true;
      let pending = folderAccess.get(f.folderPageId);
      if (!pending) {
        pending = canViewFile(userSub, { projectId: f.projectId, folderPageId: f.folderPageId }, request);
        folderAccess.set(f.folderPageId, pending);
      }
      return pending;
    }),
  );
  const visible = rows.filter((_, i) => allowed[i]);

  return visible.map((f) => ({
    type: "file" as const,
    id: f.id,
    title: f.title,
    parentFolderId: f.folderPageId,
    iconEmoji: null,
    updatedAt: f.updatedAt,
    href: `/documents/file/${f.id}`,
    sizeBytes: f.currentVersion?.sizeBytes ?? null,
    contentType: versionContentType(f.currentVersion),
    partnerVisible: f.partnerVisible,
  }));
}

/** Load non-archived agreement templates (SigningDocuments). Only called when
 *  the caller passes `canManageAgreements: true` (= isCore). Agreements with a
 *  `folderPageId` are placed inside that folder; unplaced ones (folderPageId
 *  null) continue to render at the Lab top level as before.
 *
 *  NO-WIDENING GUARANTEE: agreements → Core members only. The caller is
 *  responsible for passing `canManageAgreements` only when the viewer isCore;
 *  this function does not re-derive it, so the gate cannot be bypassed by
 *  omission. */
async function loadAgreements(
  // Wave 2: agreements derive their process label from their own `kind` column
  // rather than the shared linkedProcessMap (their "process" is always the
  // agreement's semantic role, not a specific cycle). The param is accepted but
  // unused — kept for API consistency so callers don't need a special branch.
  _linkedProcessMap?: Map<string, { label: string; href: string }>,
): Promise<DriveItem[]> {
  const rows = await prisma.signingDocument.findMany({
    // Placed-only: agreements live in the Core Agreements receiver folder. An unplaced
    // row would be one whose folder was cleared and not yet re-filed — don't float it at the Lab root.
    where: { archivedAt: null, folderPageId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, folderPageId: true, updatedAt: true, gateScope: true },
  });
  return rows.map((d) => ({
    type: "agreement" as const,
    id: d.id,
    title: d.name,
    parentFolderId: d.folderPageId,
    iconEmoji: null,
    updatedAt: d.updatedAt,
    href: `/documents/agreement/${d.id}`,
    // Signal ②: agreements always show their semantic role as the process label.
    linkedProcess: { label: agreementProcessLabel(d.gateScope), href: `/documents/agreement/${d.id}` },
  }));
}

/** Load rubrics. Only called when the caller passes `canManageAgreements: true`
 *  (= real isCore) — rubrics live in the Hiring singleton's "rubrics" bound
 *  folder, which is Core-group-scoped (Core-only access). Placed-only (unplaced
 *  ones aren't filed yet); they surface in the Hiring drive space.
 *
 *  NO-WIDENING GUARANTEE: rubrics → Core only, never widened for the hiring team. */
async function loadRubrics(
  linkedProcessMap?: Map<string, { label: string; href: string }>,
): Promise<DriveItem[]> {
  const rows = await prisma.rubric.findMany({
    where: { folderPageId: { not: null } },
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, folderPageId: true, updatedAt: true },
  });
  return rows.map((r) => ({
    type: "rubric" as const,
    id: r.id,
    title: r.name,
    parentFolderId: r.folderPageId,
    iconEmoji: null,
    updatedAt: r.updatedAt,
    href: `/hiring/rubrics/${r.id}`,
    linkedProcess: linkedProcessMap?.get(r.id) ?? null,
  }));
}

/**
 * Build a map of item-id → `{ label, href }` for every Drive item that is
 * process-bound. Called once per Drive load and the result is
 * passed down into the individual `load*` functions.
 *
 * Resolved linkages:
 *   • forms → hiring cycle (via `ApplicationCycle.applicationFormId`)
 *   • forms → hiring cycle (via `ApplicationCycle.continuedInterestFormId`)
 *   • forms → hiring domain challenge (via `CycleDomainForm`)
 *   • forms → education offering (via `EducationOffering.applicationFormId`)
 *   • agreements → a role label (always-on; hiring confidentiality vs. general)
 *   • email templates → hiring cycle decision/notification binding (first binding wins)
 *   • email templates → education offering decision binding (first binding wins)
 *
 * Rubrics: no process linkage — rubrics are shared across cycles/domains,
 * so a single back-link would be misleading. Left null.
 */
export async function buildLinkedProcessMap(): Promise<Map<string, { label: string; href: string }>> {
  const map = new Map<string, { label: string; href: string }>();

  // The four lookups are independent; the first-binding-wins rule is applied
  // below in a fixed order, so it doesn't depend on which query returns first.
  const [cycleAppForms, cycleContinuedForms, domainForms, offeringAppForms] = await Promise.all([
    prisma.applicationCycle.findMany({
      where: { applicationFormId: { not: null } },
      select: { id: true, name: true, applicationFormId: true },
    }),
    prisma.applicationCycle.findMany({
      where: { continuedInterestFormId: { not: null } },
      select: { id: true, name: true, continuedInterestFormId: true },
    }),
    // Each challenge form is bound to a specific cycle; use the cycle name.
    prisma.cycleDomainForm.findMany({
      select: {
        formId: true,
        applicationCycle: { select: { id: true, name: true } },
      },
    }),
    prisma.educationOffering.findMany({
      where: { applicationFormId: { not: null } },
      select: { id: true, title: true, applicationFormId: true },
    }),
  ]);

  for (const c of cycleAppForms) {
    if (c.applicationFormId && !map.has(c.applicationFormId)) {
      map.set(c.applicationFormId, {
        label: `Hiring ${cycleLabel(c.name)}`,
        href: `/hiring/lead/cycle/${c.id}`,
      });
    }
  }
  for (const c of cycleContinuedForms) {
    if (c.continuedInterestFormId && !map.has(c.continuedInterestFormId)) {
      map.set(c.continuedInterestFormId, {
        label: `Hiring ${cycleLabel(c.name)}`,
        href: `/hiring/lead/cycle/${c.id}`,
      });
    }
  }
  for (const df of domainForms) {
    if (!map.has(df.formId)) {
      map.set(df.formId, {
        label: `Hiring ${cycleLabel(df.applicationCycle.name)}`,
        href: `/hiring/lead/cycle/${df.applicationCycle.id}`,
      });
    }
  }
  const { manageCoursePath } = await import("~/education/lib/studio-model");
  for (const o of offeringAppForms) {
    if (o.applicationFormId && !map.has(o.applicationFormId)) {
      map.set(o.applicationFormId, {
        label: o.title,
        href: manageCoursePath(o.id),
      });
    }
  }

  // ── Agreements: kind label ─────────────────────────────────────────────────
  // Agreements carry their kind on the row itself (loaded in loadAgreements).
  // The label is derived per-row there rather than here — see loadAgreements.

  // ── Email templates: no process files one any more ────────────────────────
  // Hiring's emails stopped being templates in the cycle-timeline rebuild, and
  // education's in the pass that followed — both are now one editable,
  // unversioned email per slot (hiring-emails.server.ts,
  // education-emails.server.ts). Nothing binds an EmailTemplateVersion, so no
  // template in the library is filed against a cycle or a course.

  return map;
}

/**
 * The `linkedProcess` label for an agreement in the Drive listing. There's no
 * single "cycle" to link to (confidentiality is bound per-cycle at signing time,
 * not on the document template), so we show the agreement's role instead —
 * distinguishing the hiring-cycle gate from ordinary lab agreements.
 */
export function agreementProcessLabel(gateScope: string): string {
  return gateScope === "HiringCycle" ? "Hiring confidentiality" : "Agreement";
}

// ── Public API ────────────────────────────────────────────────────────────────

export interface LoadDriveScopeOptions {
  /**
   * The viewer's user ID (sub). Required — all access checks run as this user.
   */
  userSub: string;
  /**
   * The drive scope to load.
   */
  scope: DriveScope;
  /**
   * Optional request for per-request role-check caching (isCore/isLabMember).
   * Callers from route loaders should pass their `request` object.
   */
  request?: Request;
  /**
   * Pre-fetched Page rows for a Project-scope load, in the exact shape
   * `loadProjectPages` selects (`PROJECT_PAGE_SELECT`). When provided,
   * `loadDriveScope` skips its own `prisma.page.findMany` for the Project
   * branch — callers (e.g. the project route loader) that already fetch
   * these rows for their own page avoid a second identical query. Ignored
   * for non-Project scopes.
   */
  preloadedProjectPages?: ProjectPageRow[];
  /**
   * Pre-fetched ProjectFile rows for a Project-scope load, in the exact
   * shape `loadFiles` selects (`PROJECT_FILE_SELECT`). Same rationale as
   * `preloadedProjectPages`. Ignored for non-Project scopes.
   */
  preloadedProjectFiles?: ProjectFileRow[];
  /**
   * Signal ②: pre-built map of item-id → process linkage, built once per Drive
   * load by `buildLinkedProcessMap()`. When omitted (non-managed scopes) no
   * process pills are rendered.
   */
  linkedProcessMap?: Map<string, { label: string; href: string }>;
}

/**
 * Load all DriveItems the viewer may see in `scope`, normalised to the
 * discriminated-union `DriveItem` shape.
 *
 * ACCESS GUARANTEE (never widens vs pre-unification surfaces):
 *   - Folders/docs: each page goes through `getPageAccess`; only canView pages
 *     are returned. For project scopes, page-level access follows project
 *     membership (same as the documents hub — no per-page extra checks).
 *   - Files: returned only for projects already in the viewer's visible project
 *     set (derived upstream by the caller from the docs-hub project query).
 *   - Forms: listed by page access like any page.
 */
export async function loadDriveScope(options: LoadDriveScopeOptions): Promise<DriveItem[]> {
  return withNotebookTabCounts(await loadScopeItems(options));
}

async function loadScopeItems({
  userSub,
  scope,
  request,
  preloadedProjectPages,
  preloadedProjectFiles,
  linkedProcessMap,
}: LoadDriveScopeOptions): Promise<DriveItem[]> {
  if (scope.kind === "Member") {
    // Private drive: the viewer's own personal notes + files, owner-scoped. No
    // forms or agreements live here.
    const [pages, files] = await Promise.all([
      loadMemberPages(userSub, request),
      loadMemberFiles(userSub),
    ]);
    return [...pages, ...files].map((item) => ({ ...item, can: FULL_CAN }));
  }

  if (scope.kind === "Core" || scope.kind === "Lab") {
    const workspace = scope.kind;
    const core = workspace === "Core" ? await isCore(userSub, request) : false;
    const [pages, files, agreements, rubrics] = await Promise.all([
      loadLabPages(userSub, request, linkedProcessMap, workspace),
      loadLabFiles(userSub, request, workspace),
      core ? loadAgreements(linkedProcessMap) : Promise.resolve([] as DriveItem[]),
      core ? loadRubrics(linkedProcessMap) : Promise.resolve([] as DriveItem[]),
    ]);
    const alumnus = (await getUserRoles(userSub, request)).hasAlumniView;
    const looseFile = alumnus ? NO_CAN : FULL_CAN;
    const managed = (item: DriveItem): DriveItem => ({ ...item, can: { edit: true, organize: true, delete: false, share: false } });
    return [
      ...withFileCan(withFileAudience([...pages, ...files], true), looseFile),
      ...agreements.map(managed),
      ...rubrics.map(managed),
    ];
  }

  // EducationOffering scope — pages + uploaded files.
  if (scope.kind === "EducationOffering") {
    const { offeringId } = scope;
    const [pages, files] = await Promise.all([
      loadEducationPages(offeringId, userSub, request, linkedProcessMap),
      loadEducationFiles(offeringId),
    ]);
    const manager = await offeringEditor(userSub, offeringId, request);
    return withFileCan(withFileAudience([...pages, ...files], false), manager ? FULL_CAN : NO_CAN);
  }

  // Project scope
  const { projectId } = scope;

  // Verify the project exists (and implicitly that the caller has already gated
  // on project access — we don't re-check membership here; the route loader
  // must enforce it before calling loadDriveScope).
  const [pages, files] = await Promise.all([
    loadProjectPages(projectId, userSub, request, preloadedProjectPages, linkedProcessMap),
    loadFiles([projectId], userSub, request, preloadedProjectFiles),
  ]);

  const member = await projectEditor(userSub, projectId, request);
  return withFileCan(withFileAudience([...pages, ...files], false), member ? FULL_CAN : NO_CAN);
}
