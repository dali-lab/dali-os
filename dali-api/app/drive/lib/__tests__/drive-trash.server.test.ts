import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findMany: vi.fn(), findUnique: vi.fn(), groupBy: vi.fn() },
    projectFile: { findMany: vi.fn(), findUnique: vi.fn(), groupBy: vi.fn() },
    project: { findMany: vi.fn() },
    educationOffering: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccessBulk: vi.fn() }));
vi.mock("~/lib/fileAccess.server", () => ({ canEditFile: vi.fn() }));
vi.mock("~/lib/project-access.server", () => ({ canEditProject: vi.fn() }));
vi.mock("~/lib/page-share-access.server", () => ({ canManageSharing: vi.fn() }));
vi.mock("~/lib/space-access.server", () => ({ isReadOnlySpace: vi.fn(), projectSpaceState: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/drive/lib/drive.server", () => ({
  DRIVE_PAGE_KINDS: ["Folder", "FreeForm", "Structured", "Whiteboard", "Notebook", "Form", "Slides"],
}));
vi.mock("~/drive/lib/drive-items.server", () => ({ restoreItem: vi.fn() }));
vi.mock("~/drive/lib/page-trash.server", () => ({ purgePageSubtree: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ purgeFile: vi.fn() }));
vi.mock("~/forms/lib/form-access.server", () => ({ canManageFormPlacement: vi.fn() }));
vi.mock("~/forms/lib/form-usages.server", () => ({ formDeletionBlockers: vi.fn() }));
vi.mock("~/forms/lib/form-page.server", () => ({ deleteForm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { canEditFile } from "~/lib/fileAccess.server";
import { canEditProject } from "~/lib/project-access.server";
import { projectSpaceState } from "~/lib/space-access.server";
import { getUserRoles } from "~/lib/roles";
import { restoreItem } from "~/drive/lib/drive-items.server";
import { purgePageSubtree } from "~/drive/lib/page-trash.server";
import { purgeFile } from "~/drive/lib/file-lifecycle.server";
import { canManageFormPlacement } from "~/forms/lib/form-access.server";
import { formDeletionBlockers } from "~/forms/lib/form-usages.server";
import { deleteForm } from "~/forms/lib/form-page.server";
import {
  TRASH_BATCH_SIZE,
  TRASH_MAX_BATCHES,
  TRASH_PAGE_SIZE,
  emptyTrash,
  listTrash,
  purgeTrashed,
  restoreTrashed,
} from "~/drive/lib/drive-trash.server";

const db = prisma as unknown as {
  page: Record<"findMany" | "findUnique" | "groupBy", ReturnType<typeof vi.fn>>;
  projectFile: Record<"findMany" | "findUnique" | "groupBy", ReturnType<typeof vi.fn>>;
  project: Record<"findMany", ReturnType<typeof vi.fn>>;
  educationOffering: Record<"findMany", ReturnType<typeof vi.fn>>;
};

const AT = new Date("2026-09-30T07:20:00.000Z");
const FULL = { canView: true, canEdit: true, canComment: true, limited: false };
const VIEW_ONLY = { canView: true, canEdit: false, canComment: false, limited: false };
const OPEN_SPACE = { archived: false, earlierOnly: false, pastReader: true };

const page = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: id,
  archivedAt: AT,
  kind: "FreeForm",
  workspaceType: "Lab",
  workspaceId: null,
  parentPageId: null,
  createdById: "u1",
  ...over,
});
const file = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: id,
  archivedAt: AT,
  projectId: null,
  workspaceType: "Lab",
  workspaceId: null,
  folderPageId: null,
  ...over,
});

const accessFor = (by: Record<string, typeof FULL>) =>
  vi.mocked(getPageAccessBulk).mockImplementation(
    async (_u, pages) => new Map(pages.map((p: { id: string }) => [p.id, by[p.id] ?? FULL])) as never,
  );

beforeEach(() => {
  vi.resetAllMocks();
  db.page.findMany.mockResolvedValue([]);
  db.page.groupBy.mockResolvedValue([]);
  db.projectFile.findMany.mockResolvedValue([]);
  db.projectFile.groupBy.mockResolvedValue([]);
  db.project.findMany.mockResolvedValue([]);
  db.educationOffering.findMany.mockResolvedValue([]);
  accessFor({});
  vi.mocked(canEditFile).mockResolvedValue(true);
  vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never);
  vi.mocked(canEditProject).mockResolvedValue(false);
  vi.mocked(projectSpaceState).mockResolvedValue(OPEN_SPACE);
  vi.mocked(canManageFormPlacement).mockResolvedValue(true);
});

const list = (args: Partial<Parameters<typeof listTrash>[0]> = {}) => listTrash({ userId: "u1", ...args });

describe("listTrash: what is listed", () => {
  it("names the project or course each item was in", async () => {
    db.page.findMany.mockResolvedValueOnce([
      page("plan", { workspaceType: "Project", workspaceId: "p1" }),
      page("sheet", { workspaceType: "EducationOffering", workspaceId: "o1" }),
      page("note"),
    ]);
    db.project.findMany.mockResolvedValue([{ id: "p1", name: "Bike Share" }]);
    db.educationOffering.findMany.mockResolvedValue([{ id: "o1", title: "Intro to Design" }]);
    const names = Object.fromEntries((await list()).items.map((i) => [i.id, i.driveName]));
    expect(names).toEqual({ plan: "Bike Share", sheet: "Intro to Design", note: undefined });
  });

  it("lists only what the viewer can edit, looking past the archive", async () => {
    db.page.findMany.mockResolvedValueOnce([page("mine"), page("view-only")]);
    accessFor({ "view-only": VIEW_ONLY });
    const out = await list();
    expect(out.items.map((i) => i.id)).toEqual(["mine"]);
    expect(vi.mocked(getPageAccessBulk).mock.calls[0][3]).toMatchObject({ includeArchived: true });
  });

  it("does not list an item that could only be viewed, even in the viewer's own drive listing", async () => {
    db.page.findMany.mockResolvedValueOnce([page("p", { workspaceType: "Project", workspaceId: "pr1" })]);
    accessFor({ p: VIEW_ONLY });
    expect((await list()).items).toEqual([]);
    expect(canEditProject).toHaveBeenCalledTimes(1);
  });

  it("lists a project page the viewer can edit as a project editor, checking each project once", async () => {
    db.page.findMany.mockResolvedValueOnce([
      page("a", { workspaceType: "Project", workspaceId: "pr1" }),
      page("b", { workspaceType: "Project", workspaceId: "pr1" }),
    ]);
    accessFor({ a: VIEW_ONLY, b: VIEW_ONLY });
    vi.mocked(canEditProject).mockResolvedValue(true);
    expect((await list()).items.map((i) => i.id).sort()).toEqual(["a", "b"]);
    expect(canEditProject).toHaveBeenCalledTimes(1);
  });

  it("does not list a project page in a limited folder for a project editor the folder does not name", async () => {
    db.page.findMany.mockResolvedValueOnce([
      page("hidden", { workspaceType: "Project", workspaceId: "pr1" }),
      page("viewed", { workspaceType: "Project", workspaceId: "pr1" }),
    ]);
    accessFor({
      hidden: { canView: false, canEdit: false, canComment: false, limited: true },
      viewed: { ...VIEW_ONLY, limited: true },
    });
    vi.mocked(canEditProject).mockResolvedValue(true);
    expect((await list()).items).toEqual([]);
    expect(canEditProject).not.toHaveBeenCalled();
  });

  it.each([
    ["an ended project", { archived: true }],
    ["an earlier-term member", { earlierOnly: true }],
  ])("does not list a project page as a project editor for %s", async (_label, space) => {
    db.page.findMany.mockResolvedValueOnce([page("p", { workspaceType: "Project", workspaceId: "pr1" })]);
    accessFor({ p: VIEW_ONLY });
    vi.mocked(canEditProject).mockResolvedValue(true);
    vi.mocked(projectSpaceState).mockResolvedValue({ ...OPEN_SPACE, ...space });
    expect((await list()).items).toEqual([]);
  });

  it("keeps alumni from restoring Lab pages, but not their own personal ones", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: true } as never);
    db.page.findMany.mockResolvedValueOnce([page("lab"), page("note", { workspaceType: "Member", workspaceId: "u1" })]);
    expect((await list()).items.map((i) => i.id)).toEqual(["note"]);
  });

  it("lists a form on the form's own manage access", async () => {
    db.page.findMany.mockResolvedValueOnce([page("f1", { kind: "Form" }), page("f2", { kind: "Form" })]);
    vi.mocked(canManageFormPlacement).mockImplementation(async (_u, id) => id === "f1");
    const out = await list();
    expect(out.items.map((i) => [i.id, i.type])).toEqual([["f1", "form"]]);
    expect(vi.mocked(getPageAccessBulk).mock.calls[0][1]).toEqual([]);
  });

  it("types folders, docs and whiteboards", async () => {
    db.page.findMany.mockResolvedValueOnce([page("d"), page("f", { kind: "Folder" }), page("w", { kind: "Whiteboard" })]);
    db.page.groupBy.mockResolvedValue([]);
    expect(Object.fromEntries((await list()).items.map((i) => [i.id, i.type]))).toEqual({ d: "doc", f: "folder", w: "doc" });
  });
});

describe("listTrash: items trashed together", () => {
  it("shows a folder trashed with its contents as one row with a count", async () => {
    db.page.findMany
      .mockResolvedValueOnce([
        page("research", { kind: "Folder" }),
        page("notes", { parentPageId: "research", archivedAt: new Date(AT.getTime() + 400) }),
        page("plan", { parentPageId: "research" }),
      ])
      .mockResolvedValueOnce([{ id: "research", archivedAt: AT }]);
    db.page.groupBy.mockResolvedValue([{ archivedAt: AT, workspaceType: "Lab", workspaceId: null, _count: { _all: 6 } }]);
    db.projectFile.groupBy.mockResolvedValue([
      { archivedAt: AT, workspaceType: "Lab", workspaceId: null, projectId: null, _count: { _all: 2 } },
    ]);
    const out = await list();
    expect(out.items.map((i) => [i.id, i.inside])).toEqual([["research", 8]]);
  });

  it("lists an item on its own when its folder was trashed at a different time", async () => {
    db.page.findMany
      .mockResolvedValueOnce([page("old", { parentPageId: "folder", archivedAt: new Date(AT.getTime() - 60_000) })])
      .mockResolvedValueOnce([{ id: "folder", archivedAt: AT }]);
    expect((await list()).items.map((i) => i.id)).toEqual(["old"]);
  });

  it("folds a file trashed with its folder under it, and lists one trashed alone", async () => {
    db.projectFile.findMany.mockResolvedValueOnce([
      file("inside", { folderPageId: "research" }),
      file("alone", { folderPageId: "other", archivedAt: new Date(AT.getTime() - 5000) }),
    ]);
    db.page.findMany.mockImplementation(async (args: { where: { id?: unknown } }) =>
      args.where.id ? [{ id: "research", archivedAt: AT }, { id: "other", archivedAt: AT }] : [],
    );
    expect((await list()).items.map((i) => i.id)).toEqual(["alone"]);
  });

  it("counts nothing for a plain document", async () => {
    db.page.findMany.mockResolvedValueOnce([page("doc")]);
    const out = await list();
    expect(out.items[0].inside).toBe(0);
    expect(db.page.groupBy).not.toHaveBeenCalled();
  });
});

describe("listTrash: narrowing in the query", () => {
  const where = () => db.page.findMany.mock.calls[0][0].where.AND;

  it("never reads another member's personal pages or files", async () => {
    await list();
    expect(where()[1]).toEqual({ OR: [{ workspaceType: { not: "Member" } }, { workspaceId: "u1" }] });
    expect(db.projectFile.findMany.mock.calls[0][0].where.AND[1].OR).toContainEqual({ workspaceId: "u1" });
  });

  it("filters to one drive in the query, for pages and files", async () => {
    await list({ drive: "project:pr1" });
    expect(where()[1]).toEqual({ workspaceType: "Project", workspaceId: "pr1" });
    expect(db.projectFile.findMany.mock.calls[0][0].where.AND[1]).toEqual({
      OR: [{ projectId: "pr1" }, { workspaceType: "Project", workspaceId: "pr1" }],
    });
  });

  it("maps My Drive to the viewer's own workspace and an unknown drive to nothing", async () => {
    await list({ drive: "mine" });
    expect(where()[1]).toEqual({ workspaceType: "Member", workspaceId: "u1" });
    db.page.findMany.mockClear();
    await list({ drive: "nonsense" });
    expect(where()[1]).toEqual({ id: { in: [] } });
  });

  it("reports the drive each row came from", async () => {
    db.page.findMany.mockResolvedValueOnce([page("a", { workspaceType: "Project", workspaceId: "pr1" }), page("b")]);
    db.projectFile.findMany.mockResolvedValueOnce([file("c", { projectId: "pr2" })]);
    expect(Object.fromEntries((await list()).items.map((i) => [i.id, i.drive]))).toEqual({
      a: "project:pr1",
      b: "lab",
      c: "project:pr2",
    });
  });

  it("reports a Core page or file as Core's, and filters the Core drive by the Core workspace", async () => {
    db.page.findMany.mockResolvedValueOnce([page("a", { workspaceType: "Core" })]);
    db.projectFile.findMany.mockResolvedValueOnce([file("c", { workspaceType: "Core" })]);
    expect(Object.fromEntries((await list()).items.map((i) => [i.id, i.drive]))).toEqual({ a: "core", c: "core" });
    db.page.findMany.mockClear();
    db.projectFile.findMany.mockClear();
    await list({ drive: "core" });
    expect(where()[1]).toEqual({ workspaceType: "Core" });
    expect(db.projectFile.findMany.mock.calls[0][0].where.AND[1]).toEqual({ projectId: null, workspaceType: "Core" });
  });

  it("keeps Core pages out of the Lab drive filter", async () => {
    await list({ drive: "lab" });
    expect(where()[1]).toEqual({ workspaceType: "Lab" });
  });
});

describe("listTrash: files", () => {
  it("checks every file on its own access, never one answer per folder", async () => {
    db.projectFile.findMany.mockResolvedValueOnce([
      file("shared-with-me", { folderPageId: "folder-1" }),
      file("not-shared", { folderPageId: "folder-1" }),
    ]);
    db.page.findMany.mockImplementation(async (args: { where: { id?: unknown } }) => (args.where.id ? [] : []));
    vi.mocked(canEditFile).mockImplementation(async (_u, f) => (f as { id: string }).id === "shared-with-me");
    const out = await list();
    expect(out.items.map((i) => i.id)).toEqual(["shared-with-me"]);
    expect(canEditFile).toHaveBeenCalledTimes(2);
  });
});

describe("listTrash: paging", () => {
  const rows = (count: number, from = 0) =>
    Array.from({ length: count }, (_, i) => page(`p${String(from + i).padStart(5, "0")}`, { archivedAt: new Date(AT.getTime() - (from + i) * 5000) }));

  it("returns a page of rows and a cursor at the last one", async () => {
    db.page.findMany.mockResolvedValueOnce(rows(TRASH_BATCH_SIZE));
    const out = await list();
    expect(out.items).toHaveLength(TRASH_PAGE_SIZE);
    expect(out.nextCursor).toBe(`${rows(TRASH_PAGE_SIZE).at(-1)!.archivedAt!.toISOString()}|p00049~done`);
  });

  it("keeps scanning until enough rows qualify, up to the scan cap", async () => {
    db.page.findMany.mockImplementation(async () => rows(TRASH_BATCH_SIZE));
    accessFor(Object.fromEntries(rows(TRASH_BATCH_SIZE).map((r) => [r.id, VIEW_ONLY])));
    const out = await list();
    expect(out.items).toEqual([]);
    expect(db.page.findMany.mock.calls.filter((c) => c[0].where?.AND)).toHaveLength(TRASH_MAX_BATCHES);
    expect(out.nextCursor).not.toBeNull();
  });

  it("resumes each table from its own position and treats a bad cursor as the start", async () => {
    await list({ cursor: `${AT.toISOString()}|p1~done` });
    expect(db.page.findMany.mock.calls[0][0].where.AND[2].OR[1]).toEqual({ archivedAt: AT, id: { lt: "p1" } });
    expect(db.projectFile.findMany).not.toHaveBeenCalled();
    db.page.findMany.mockClear();
    await list({ cursor: "garbage" });
    expect(db.page.findMany.mock.calls[0][0].where.AND[2]).toEqual({});
  });

  it("asks for a bounded batch", async () => {
    await list();
    expect(db.page.findMany.mock.calls[0][0].take).toBe(TRASH_BATCH_SIZE);
    expect(db.projectFile.findMany.mock.calls[0][0].take).toBe(TRASH_BATCH_SIZE);
  });
});

describe("restoreTrashed", () => {
  it("restores a group through its top-level item and a file by its own id", async () => {
    vi.mocked(restoreItem).mockResolvedValue({ ok: true, alreadyLive: false, restoredFolders: 0, rehomedTo: null });
    await restoreTrashed({ userId: "u1", type: "folder", id: "research" });
    await restoreTrashed({ userId: "u1", type: "file", id: "f1", via: "mcp" });
    expect(vi.mocked(restoreItem).mock.calls.map(([a]) => [a.item, a.via])).toEqual([
      [{ type: "page", id: "research" }, undefined],
      [{ type: "file", id: "f1" }, "mcp"],
    ]);
  });
});

describe("purgeTrashed", () => {
  it("deletes a trashed folder with what was trashed in it, for someone who can edit it", async () => {
    db.page.findUnique.mockResolvedValue(page("research", { kind: "Folder" }));
    vi.mocked(purgePageSubtree).mockResolvedValue({ ok: true, pages: 3, files: 2 });
    expect(await purgeTrashed({ userId: "u1", type: "folder", id: "research" })).toEqual({ ok: true, items: 5 });
    expect(purgePageSubtree).toHaveBeenCalledWith(expect.objectContaining({ pageId: "research", actorId: "u1" }));
  });

  it("refuses someone who can only view, and anything not in the trash", async () => {
    db.page.findUnique.mockResolvedValue(page("p"));
    accessFor({ p: VIEW_ONLY });
    expect(await purgeTrashed({ userId: "u1", type: "doc", id: "p" })).toMatchObject({ ok: false, status: 403 });
    accessFor({});
    db.page.findUnique.mockResolvedValue(page("p", { archivedAt: null }));
    expect(await purgeTrashed({ userId: "u1", type: "doc", id: "p" })).toMatchObject({ ok: false, status: 400 });
    expect(purgePageSubtree).not.toHaveBeenCalled();
  });

  it("passes on why a folder could not be deleted", async () => {
    db.page.findUnique.mockResolvedValue(page("f", { kind: "Folder" }));
    vi.mocked(purgePageSubtree).mockResolvedValue({ ok: false, status: 409, error: "This folder holds a form." });
    expect(await purgeTrashed({ userId: "u1", type: "folder", id: "f" })).toEqual({ ok: false, status: 409, error: "This folder holds a form." });
  });

  it("deletes a file only on file edit access", async () => {
    db.projectFile.findUnique.mockResolvedValue(file("f1"));
    vi.mocked(canEditFile).mockResolvedValue(false);
    expect(await purgeTrashed({ userId: "u1", type: "file", id: "f1" })).toMatchObject({ ok: false, status: 403 });
    vi.mocked(canEditFile).mockResolvedValue(true);
    expect(await purgeTrashed({ userId: "u1", type: "file", id: "f1" })).toEqual({ ok: true, items: 1 });
    expect(purgeFile).toHaveBeenCalledTimes(1);
  });

  it("refuses a form that is still in use and deletes one that is not", async () => {
    db.page.findUnique.mockResolvedValue(page("form", { kind: "Form", title: "Intake" }));
    vi.mocked(formDeletionBlockers).mockResolvedValueOnce(["the 26F application"]);
    expect(await purgeTrashed({ userId: "u1", type: "form", id: "form" })).toMatchObject({ ok: false, status: 409 });
    expect(deleteForm).not.toHaveBeenCalled();
    vi.mocked(formDeletionBlockers).mockResolvedValueOnce([]);
    expect(await purgeTrashed({ userId: "u1", type: "form", id: "form" })).toEqual({ ok: true, items: 1 });
    expect(deleteForm).toHaveBeenCalledWith("form", "u1", { request: undefined });
  });
});

describe("emptyTrash", () => {
  it("deletes every top-level item the viewer can, counting what was inside", async () => {
    db.page.findMany.mockResolvedValueOnce([page("a", { kind: "Folder" }), page("b"), page("c")]);
    db.projectFile.findMany.mockResolvedValueOnce([file("f")]);
    accessFor({ c: VIEW_ONLY });
    vi.mocked(purgePageSubtree).mockImplementation(async ({ pageId }) => ({ ok: true, pages: pageId === "a" ? 4 : 1, files: 0 }));
    const out = await emptyTrash({ userId: "u1" });
    expect(out).toEqual({ purged: 3, items: 6, skipped: 0, reason: null, more: false });
    expect(purgePageSubtree).toHaveBeenCalledTimes(2);
    expect(vi.mocked(purgePageSubtree).mock.calls.map(([a]) => a.pageId).sort()).toEqual(["a", "b"]);
  });

  it("is limited to one drive when asked", async () => {
    await emptyTrash({ userId: "u1", drive: "mine" });
    expect(db.page.findMany.mock.calls[0][0].where.AND[1]).toEqual({ workspaceType: "Member", workspaceId: "u1" });
  });

  it("leaves what is blocked and says why", async () => {
    db.page.findMany.mockResolvedValueOnce([page("folder", { kind: "Folder" }), page("doc")]);
    vi.mocked(purgePageSubtree).mockImplementation(async ({ pageId }) =>
      pageId === "folder" ? { ok: false, status: 409, error: "This folder holds a form. Delete the form first." } : { ok: true, pages: 1, files: 0 },
    );
    expect(await emptyTrash({ userId: "u1" })).toEqual({
      purged: 1,
      items: 1,
      skipped: 1,
      reason: "This folder holds a form. Delete the form first.",
      more: false,
    });
  });

  it("stops at a fixed number per pass and says there is more", async () => {
    db.page.findMany.mockResolvedValue(
      Array.from({ length: 200 }, (_, i) => page(`p${i}`, { archivedAt: new Date(AT.getTime() - i * 5000) })),
    );
    vi.mocked(purgePageSubtree).mockResolvedValue({ ok: true, pages: 1, files: 0 });
    const out = await emptyTrash({ userId: "u1" });
    expect(out.purged).toBeLessThanOrEqual(250);
    expect(out.more).toBe(true);
  });
});
