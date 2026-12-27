import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/space-access.server", () => ({ projectSpaceState: vi.fn(), offeringSpaceState: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({ copyObject: vi.fn(), isS3Configured: vi.fn() }));
vi.mock("~/drive/lib/page-create.server", () => ({ createPage: vi.fn() }));
vi.mock("~/drive/lib/page-copy.server", () => ({ copyPageContent: vi.fn() }));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
    projectFile: { findUnique: vi.fn(), findMany: vi.fn() },
    signingDocument: { findUnique: vi.fn(), update: vi.fn() },
    rubric: { findUnique: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isProjectMember: vi.fn(),
  isLabMember: vi.fn(),
  getUserRoles: vi.fn(),
}));
vi.mock("~/lib/offering-manager.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("~/lib/page-share-access.server", () => ({ canManageSharing: vi.fn() }));
vi.mock("~/forms/lib/form-access.server", () => ({ canManageFormPlacement: vi.fn() }));
vi.mock("~/forms/lib/form-page.server", () => ({ createForm: vi.fn(), renameForm: vi.fn(), setFormArchived: vi.fn() }));
vi.mock("~/lib/fileAccess.server", () => ({ canEditFile: vi.fn(), canViewFile: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({
  moveFile: vi.fn(),
  createFileWithVersion: vi.fn(),
  restoreFile: vi.fn(),
  trashFile: vi.fn(),
  updateFile: vi.fn(),
}));
vi.mock("~/drive/lib/page-trash.server", () => ({ restorePageSubtree: vi.fn(), trashPage: vi.fn() }));
vi.mock("~/drive/lib/page-update.server", () => ({ updatePage: vi.fn() }));
vi.mock("~/calendar/lib/notebooks.server", () => ({ trashNote: vi.fn() }));
vi.mock("~/members/lib/personal-notes-actions.server", () => ({ createNote: vi.fn() }));
vi.mock("~/drive/lib/page-rename.server", () => ({
  canEditPageMetadata: vi.fn(),
  isRenamableWorkspace: vi.fn(),
  resolveRenameTitle: vi.fn(),
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/events/emit.server", () => ({ emit: vi.fn(), memberActor: vi.fn(() => ({ type: "member" })), withEvents: vi.fn() }));
vi.mock("~/drive/lib/page-moved.server", () => ({ emitPageMoved: vi.fn() }));
vi.mock("~/lib/pages.server", () => ({
  MAX_PAGE_DEPTH: 6,
  collectSubtree: vi.fn(),
  createLabPage: vi.fn(),
  createProjectPage: vi.fn(),
}));
vi.mock("~/drive/lib/drive-receivers.server", () => ({ clearTypeIfLeavingRoot: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn(), getPageAccessBulk: vi.fn(), PAGE_ACCESS_SELECT: { id: true }, isUnderGoverningScope: vi.fn() }));
vi.mock("~/drive/lib/notebook-access.server", () => ({ addToNotebook: vi.fn(), loadManageableNotebook: vi.fn() }));
vi.mock("~/drive/lib/page-names.server", () => ({ uniqueTitle: vi.fn() }));
vi.mock("~/drive/lib/page-ancestry.server", async (importActual) => ({
  ...(await importActual<typeof import("~/drive/lib/page-ancestry.server")>()),
  loadAncestorChain: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember, isLabMember, getUserRoles } from "~/lib/roles";
import { canViewFile } from "~/lib/fileAccess.server";
import { createFileWithVersion } from "~/drive/lib/file-lifecycle.server";
import { getPageAccess, getPageAccessBulk } from "~/lib/pageAccess.server";
import { uniqueTitle } from "~/drive/lib/page-names.server";
import { loadAncestorChain, type ChainRow } from "~/drive/lib/page-ancestry.server";
import { createPage } from "~/drive/lib/page-create.server";
import { copyPageContent } from "~/drive/lib/page-copy.server";
import { copyObject, isS3Configured } from "~/lib/s3.server";
import { offeringSpaceState, projectSpaceState } from "~/lib/space-access.server";
import { copyItem } from "~/drive/lib/drive-items.server";

const m = prisma as any;
const open = { archived: false, earlierOnly: false, pastReader: false };
const edit = { canView: true, canEdit: true, canComment: true };
const view = { canView: true, canEdit: false, canComment: true };

const chainRow = (id: string, over: Partial<ChainRow> = {}): ChainRow => ({
  id,
  title: id,
  parentPageId: null,
  scopeKind: null,
  scopeGroupId: null,
  scopePermission: null,
  createdById: null,
  workspaceType: "Project",
  workspaceId: "now",
  kind: "Folder",
  archivedAt: null,
  ...over,
});

const pageRow = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: id,
  kind: "FreeForm",
  parentPageId: null,
  iconEmoji: null,
  coverImageUrl: null,
  position: 3,
  archivedAt: null,
  workspaceType: "Project",
  workspaceId: "past",
  ...over,
});

const copyPage = (id: string, target: { folderId: string | null; drive?: { workspaceType: any; workspaceId: string | null } }) =>
  copyItem({ item: { type: "page", id }, userId: "u1", target });
const intoProject = { folderId: null, drive: { workspaceType: "Project" as const, workspaceId: "now" } };

let created = 0;
beforeEach(() => {
  vi.resetAllMocks();
  created = 0;
  vi.mocked(projectSpaceState).mockResolvedValue(open);
  vi.mocked(offeringSpaceState).mockResolvedValue({ archived: false, pastReader: false, instructor: false });
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(true);
  vi.mocked(isLabMember).mockResolvedValue(true);
  vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never);
  vi.mocked(getPageAccess).mockResolvedValue(view as never);
  vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) => new Map(pages.map((p) => [p.id, view as never])));
  vi.mocked(uniqueTitle).mockImplementation(async ({ title }) => title);
  vi.mocked(loadAncestorChain).mockResolvedValue([]);
  vi.mocked(createPage).mockImplementation(async () => ({ id: `new-${++created}` }));
  vi.mocked(canViewFile).mockResolvedValue(true);
  vi.mocked(createFileWithVersion).mockResolvedValue({ id: "new-file", versionId: "v" });
  vi.mocked(isS3Configured).mockReturnValue(false);
  m.page.findUnique.mockResolvedValue(pageRow("doc"));
  m.page.findMany.mockResolvedValue([]);
  m.page.findFirst.mockResolvedValue({ position: 4 });
  m.projectFile.findMany.mockResolvedValue([]);
});

describe("copyItem: documents", () => {
  it("copies a read-only document into a space the viewer edits, with its body", async () => {
    const result = await copyPage("doc", intoProject);
    expect(result).toMatchObject({ ok: true, id: "new-1", title: "doc", pages: 1, files: 0, to: { workspaceType: "Project", workspaceId: "now", folderId: null } });
    expect(vi.mocked(createPage).mock.calls[0][0].data).toMatchObject({
      workspaceType: "Project",
      workspaceId: "now",
      parentPageId: null,
      createdById: "u1",
      isTemplate: false,
      position: 5,
    });
    expect(copyPageContent).toHaveBeenCalledWith(expect.objectContaining({ id: "doc" }), "new-1", "u1");
  });

  it("gives the copy the access of the place it lands in", async () => {
    await copyPage("doc", intoProject);
    expect(vi.mocked(createPage).mock.calls[0][0].data).toMatchObject({ linkAccess: "Inherit", linkPermission: "View" });
  });

  it("refuses a destination the viewer cannot edit", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(false);
    const result = await copyPage("doc", intoProject);
    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(createPage).not.toHaveBeenCalled();
  });

  it("refuses an ended project as a destination for a team member", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue({ archived: true, earlierOnly: false, pastReader: true });
    expect(await copyPage("doc", intoProject)).toMatchObject({ ok: false, status: 403 });
  });

  it("lets Core copy into an ended project", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue({ archived: true, earlierOnly: false, pastReader: true });
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    expect(await copyPage("doc", intoProject)).toMatchObject({ ok: true });
  });

  it("refuses a project the viewer was only on in an earlier term", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue({ archived: false, earlierOnly: true, pastReader: true });
    expect(await copyPage("doc", intoProject)).toMatchObject({ ok: false, status: 403 });
  });

  it("refuses a destination folder the viewer cannot edit", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([chainRow("dest")]);
    vi.mocked(getPageAccess).mockImplementation(async (_u, id) => (id === "dest" ? (view as never) : (view as never)));
    expect(await copyPage("doc", { folderId: "dest" })).toMatchObject({ ok: false, status: 403 });
  });

  it("copies into a folder the viewer can edit", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([chainRow("dest")]);
    vi.mocked(getPageAccess).mockImplementation(async (_u, id) => (id === "dest" ? (edit as never) : (view as never)));
    const result = await copyPage("doc", { folderId: "dest" });
    expect(result).toMatchObject({ ok: true, to: { folderId: "dest" } });
    expect(vi.mocked(createPage).mock.calls[0][0].data.parentPageId).toBe("dest");
  });

  it("lets a viewer copy into their own My Drive and no one else's", async () => {
    const mine = { folderId: null, drive: { workspaceType: "Member" as const, workspaceId: "u1" } };
    expect(await copyPage("doc", mine)).toMatchObject({ ok: true });
    const theirs = { folderId: null, drive: { workspaceType: "Member" as const, workspaceId: "u2" } };
    expect(await copyPage("doc", theirs)).toMatchObject({ ok: false, status: 403 });
  });

  it("refuses a top-level drop at a group root", async () => {
    expect(await copyPage("doc", { folderId: null })).toMatchObject({ ok: false, status: 400 });
  });

  it("does not copy what the viewer cannot see", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canEdit: false, canComment: false } as never);
    expect(await copyPage("doc", intoProject)).toMatchObject({ ok: false, status: 404 });
  });

  it("does not copy a trashed document", async () => {
    m.page.findUnique.mockResolvedValue(pageRow("doc", { archivedAt: new Date() }));
    expect(await copyPage("doc", intoProject)).toMatchObject({ ok: false, status: 404 });
  });

  it("names the copy with the destination's collision rule", async () => {
    vi.mocked(uniqueTitle).mockResolvedValue("doc 2");
    expect(await copyPage("doc", intoProject)).toMatchObject({ title: "doc 2" });
  });

  it("refuses kinds it cannot copy yet", async () => {
    m.page.findUnique.mockResolvedValue(pageRow("book", { kind: "Notebook" }));
    expect(await copyPage("book", intoProject)).toMatchObject({ ok: false, status: 400 });
    expect(await copyItem({ item: { type: "form", id: "f" }, userId: "u1", target: intoProject })).toMatchObject({ ok: false, status: 400 });
  });
});

describe("copyItem: folders", () => {
  beforeEach(() => {
    m.page.findUnique.mockResolvedValue(pageRow("top", { kind: "Folder" }));
  });

  it("copies a folder deeply: live contents, nesting kept, hidden and unsupported items left behind", async () => {
    m.page.findMany
      .mockResolvedValueOnce([
        pageRow("sub", { kind: "Folder", parentPageId: "top", position: 0 }),
        pageRow("a", { parentPageId: "top", position: 1 }),
        pageRow("nb", { kind: "Notebook", parentPageId: "top", position: 2 }),
        pageRow("secret", { parentPageId: "top", position: 3 }),
      ])
      .mockResolvedValueOnce([pageRow("deep", { parentPageId: "sub", position: 0 })])
      .mockResolvedValue([]);
    vi.mocked(getPageAccessBulk).mockImplementation(
      async (_u, pages) => new Map(pages.map((p) => [p.id, (p.id === "secret" ? { canView: false, canEdit: false, canComment: false } : view) as never])),
    );
    const result = await copyPage("top", intoProject);
    expect(result).toMatchObject({ ok: true, pages: 4, skipped: 1 });
    const made = vi.mocked(createPage).mock.calls.map((c) => c[0].data);
    expect(made.map((d) => d.title)).toEqual(["top", "sub", "a", "deep"]);
    expect(made[1].parentPageId).toBe("new-1");
    expect(made[2].parentPageId).toBe("new-1");
    expect(made[3].parentPageId).toBe("new-2");
    expect(made.every((d) => d.linkAccess === "Inherit" && d.linkPermission === "View")).toBe(true);
    expect(made.every((d) => d.workspaceType === "Project" && d.workspaceId === "now")).toBe(true);
    expect(m.page.findMany.mock.calls[0][0].where).toMatchObject({ archivedAt: null });
  });

  it("copies the live files inside the folder tree, into the matching new folders", async () => {
    m.page.findMany.mockResolvedValueOnce([pageRow("sub", { kind: "Folder", parentPageId: "top" })]).mockResolvedValue([]);
    m.projectFile.findMany.mockResolvedValue([
      { id: "f1", title: "a.pdf", folderPageId: "top", projectId: "past" },
      { id: "f2", title: "b.pdf", folderPageId: "sub", projectId: "past" },
      { id: "f3", title: "hidden.pdf", folderPageId: "sub", projectId: "past" },
    ]);
    vi.mocked(canViewFile).mockImplementation(async (_u, f) => (f as { id: string }).id !== "f3");
    m.projectFile.findUnique.mockResolvedValue({ currentVersion: { s3Key: "uploads/x/a.pdf", fileName: "a.pdf", contentType: "application/pdf", sizeBytes: 9 } });
    const result = await copyPage("top", intoProject);
    expect(result).toMatchObject({ ok: true, files: 2 });
    expect(m.projectFile.findMany.mock.calls[0][0].where).toMatchObject({ archivedAt: null });
    const placed = vi.mocked(createFileWithVersion).mock.calls.map((c) => c[0].file);
    expect(placed.map((f) => f.folderPageId)).toEqual(["new-1", "new-2"]);
    expect(placed[0]).toMatchObject({ projectId: "now", title: "a.pdf" });
  });

  it("refuses a copy that would nest past the depth limit", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([chainRow("dest", { parentPageId: "p5" }), ...["p5", "p4", "p3", "p2"].map((id, i, all) => chainRow(id, { parentPageId: all[i + 1] ?? null }))]);
    vi.mocked(getPageAccess).mockResolvedValue(edit as never);
    m.page.findMany.mockResolvedValueOnce([pageRow("sub", { kind: "Folder", parentPageId: "top" })]).mockResolvedValueOnce([pageRow("deep", { parentPageId: "sub" })]).mockResolvedValue([]);
    expect(await copyPage("top", { folderId: "dest" })).toMatchObject({ ok: false, status: 400 });
    expect(createPage).not.toHaveBeenCalled();
  });
});

describe("copyItem: files", () => {
  const file = { id: "file", title: "report.pdf", archivedAt: null, projectId: "past", workspaceType: null, workspaceId: null, folderPageId: null };
  const version = { s3Key: "uploads/old/report.pdf", fileName: "report.pdf", contentType: "application/pdf", sizeBytes: 12 };
  beforeEach(() => {
    m.projectFile.findUnique.mockImplementation(async (args: { select: object }) => ("currentVersion" in args.select ? { currentVersion: version } : file));
  });
  const copyFile = () => copyItem({ item: { type: "file", id: "file" }, userId: "u1", target: intoProject });

  it("copies the stored object to a new key when S3 is configured", async () => {
    vi.mocked(isS3Configured).mockReturnValue(true);
    expect(await copyFile()).toMatchObject({ ok: true, id: "new-file", files: 1 });
    const [from, to] = vi.mocked(copyObject).mock.calls[0];
    expect(from).toBe("uploads/old/report.pdf");
    expect(to).toMatch(/^uploads\/.+\/report\.pdf$/);
    expect(vi.mocked(createFileWithVersion).mock.calls[0][0].version).toMatchObject({ s3Key: to, contentType: "application/pdf", sizeBytes: 12 });
  });

  it("points the copy at the same object when S3 is not configured", async () => {
    await copyFile();
    expect(copyObject).not.toHaveBeenCalled();
    expect(vi.mocked(createFileWithVersion).mock.calls[0][0].version.s3Key).toBe("uploads/old/report.pdf");
  });

  it("places the file in the destination project", async () => {
    await copyFile();
    expect(vi.mocked(createFileWithVersion).mock.calls[0][0].file).toMatchObject({ projectId: "now", title: "report.pdf", folderPageId: null });
  });

  it("does not copy a file the viewer cannot view", async () => {
    vi.mocked(canViewFile).mockResolvedValue(false);
    expect(await copyFile()).toMatchObject({ ok: false, status: 404 });
    expect(createFileWithVersion).not.toHaveBeenCalled();
  });

  it("refuses a destination the viewer cannot edit", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(false);
    expect(await copyFile()).toMatchObject({ ok: false, status: 403 });
  });
});
