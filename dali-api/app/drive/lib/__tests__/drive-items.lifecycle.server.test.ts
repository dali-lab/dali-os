import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/space-access.server", async () => (await import("~/lib/__tests__/space-access.mock")).openSpaceMock());
vi.mock("~/lib/db.server", () => ({
  prisma: {
    projectFile: { findUnique: vi.fn() },
    page: { findUnique: vi.fn(), count: vi.fn(), update: vi.fn() },
    form: { update: vi.fn(), findMany: vi.fn() },
    signingDocument: { count: vi.fn() },
    rubric: { count: vi.fn() },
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
vi.mock("~/forms/lib/form-usages.server", () => ({ formTrashBlocker: vi.fn().mockResolvedValue(null) }));
vi.mock("~/forms/lib/form-page.server", () => ({ createForm: vi.fn(), renameForm: vi.fn(), setFormArchived: vi.fn() }));
vi.mock("~/lib/fileAccess.server", () => ({ canEditFile: vi.fn(), canManageFileSharing: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({
  moveFile: vi.fn(),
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
vi.mock("~/lib/events/emit.server", () => ({ emit: vi.fn(), memberActor: vi.fn(), withEvents: vi.fn() }));
vi.mock("~/drive/lib/page-moved.server", () => ({ emitPageMoved: vi.fn() }));
vi.mock("~/lib/pages.server", () => ({
  MAX_PAGE_DEPTH: 6,
  collectSubtree: vi.fn(),
  createLabPage: vi.fn(),
  createProjectPage: vi.fn(),
}));
vi.mock("~/drive/lib/drive-receivers.server", () => ({ clearTypeIfLeavingRoot: vi.fn() }));
vi.mock("~/drive/lib/drive-roots.server", () => ({ findRoot: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/drive/lib/item-access.server", () => ({ pageCapabilities: vi.fn() }));
vi.mock("~/drive/lib/notebook-access.server", () => ({ addToNotebook: vi.fn(), loadManageableNotebook: vi.fn() }));
vi.mock("~/drive/lib/page-names.server", () => ({ uniqueTitle: vi.fn() }));
vi.mock("~/drive/lib/page-ancestry.server", async (importActual) => ({
  ...(await importActual<typeof import("~/drive/lib/page-ancestry.server")>()),
  loadAncestorChain: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { isLabMember, isCore, isProjectMember, getUserRoles } from "~/lib/roles";
import { canEditFile, canManageFileSharing } from "~/lib/fileAccess.server";
import { canManageFormPlacement } from "~/forms/lib/form-access.server";
import { createForm, renameForm, setFormArchived } from "~/forms/lib/form-page.server";
import { formTrashBlocker } from "~/forms/lib/form-usages.server";
import { restoreFile, trashFile, updateFile } from "~/drive/lib/file-lifecycle.server";
import { restorePageSubtree, trashPage } from "~/drive/lib/page-trash.server";
import { updatePage } from "~/drive/lib/page-update.server";
import { trashNote } from "~/calendar/lib/notebooks.server";
import { createNote } from "~/members/lib/personal-notes-actions.server";
import { canEditPageMetadata, isRenamableWorkspace, resolveRenameTitle } from "~/drive/lib/page-rename.server";
import { createLabPage, createProjectPage, collectSubtree } from "~/lib/pages.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { pageCapabilities } from "~/drive/lib/item-access.server";
import { loadManageableNotebook } from "~/drive/lib/notebook-access.server";
import { uniqueTitle } from "~/drive/lib/page-names.server";
import { loadAncestorChain, type ChainRow } from "~/drive/lib/page-ancestry.server";
import { findRoot } from "~/drive/lib/drive-roots.server";
import { createItem, renameItem, restoreItem, trashItem } from "~/drive/lib/drive-items.server";

const m = prisma as any;

const page = (over: Record<string, unknown> = {}) => ({
  id: "p1",
  kind: "FreeForm",
  workspaceType: "Lab",
  workspaceId: null,
  parentPageId: null,
  folderType: null,
  archivedAt: null,
  parent: null,
  ...over,
});

const row = (id: string, over: Partial<ChainRow> = {}): ChainRow => ({
  id,
  title: id,
  parentPageId: null,
  scopeKind: null,
  scopeGroupId: null,
  scopePermission: null,
  createdById: null,
  workspaceType: "Lab",
  workspaceId: null,
  kind: "Folder",
  archivedAt: null,
  ...over,
});

const edit = { canView: true, canEdit: true, canComment: true } as never;
const view = { canView: true, canEdit: false, canComment: true } as never;
const trashedAt = new Date("2026-12-01T00:00:00Z");
const CAN = { view: true, edit: true, organize: true, delete: true, share: true };
const CANNOT = { view: true, edit: false, organize: false, delete: false, share: false };

beforeEach(() => {
  vi.resetAllMocks();
  m.form.findMany.mockResolvedValue([]);
  m.page.findUnique.mockResolvedValue(page());
  m.signingDocument.count.mockResolvedValue(0);
  m.rubric.count.mockResolvedValue(0);
  vi.mocked(isRenamableWorkspace).mockReturnValue(true);
  vi.mocked(canEditPageMetadata).mockResolvedValue(true);
  vi.mocked(canManageFormPlacement).mockResolvedValue(true);
  vi.mocked(canEditFile).mockResolvedValue(true);
  vi.mocked(getPageAccess).mockResolvedValue(edit);
  vi.mocked(pageCapabilities).mockResolvedValue(CAN);
  vi.mocked(isLabMember).mockResolvedValue(true);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never);
  vi.mocked(collectSubtree).mockResolvedValue({ ids: [], height: 0 });
  vi.mocked(trashPage).mockResolvedValue({ archivedDescendants: 0, archivedFiles: 0 });
  vi.mocked(uniqueTitle).mockImplementation(async ({ title }) => title);
  vi.mocked(loadAncestorChain).mockResolvedValue([]);
});

describe("trashItem: protected folders", () => {
  it("refuses to delete the Hiring folder, which hiring files into", async () => {
    m.page.findUnique.mockResolvedValue(
      page({ kind: "Folder", workspaceType: "Core", processType: "HiringCycle", processId: "hiring" }),
    );
    expect(await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toEqual({
      ok: false,
      status: 400,
      error: "The Hiring folder can't be deleted",
    });
    expect(trashPage).not.toHaveBeenCalled();
  });

  it("refuses to delete the Core root, and still trashes an ordinary Core folder", async () => {
    m.page.findUnique.mockResolvedValue(page({ kind: "Folder", workspaceType: "Core", folderType: "Root" }));
    expect(await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({ ok: false, status: 400 });
    m.page.findUnique.mockResolvedValue(page({ kind: "Folder", workspaceType: "Core" }));
    expect(await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({ ok: true });
  });
});

describe("trashItem: folders", () => {
  beforeEach(() => m.page.findUnique.mockResolvedValue(page({ kind: "Folder" })));

  it("trashes a folder with its contents, files included, without asking for it to be empty", async () => {
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["c1", "c2"], height: 1 });
    vi.mocked(trashPage).mockResolvedValue({ archivedDescendants: 2, archivedFiles: 3 });

    const result = await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" });

    expect(result).toEqual({ ok: true, alreadyInTrash: false, archivedDescendants: 2, archivedFiles: 3 });
    expect(trashPage).toHaveBeenCalledWith(
      expect.objectContaining({ pageId: "p1", files: true, data: expect.objectContaining({ folderType: null }) }),
    );
    expect(vi.mocked(trashPage).mock.calls[0][0]).not.toHaveProperty("subtree", false);
    expect(m.page.count).not.toHaveBeenCalled();
  });

  it("does not count what the viewer can't see as a blocker", async () => {
    m.page.count.mockResolvedValue(5);
    const result = await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" });
    expect(result.ok).toBe(true);
  });

  it("refuses a folder holding agreements or rubrics, which can't be trashed", async () => {
    m.rubric.count.mockResolvedValue(1);
    const result = await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" });
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(trashPage).not.toHaveBeenCalled();
  });

  it("refuses a folder holding a form a feature uses, naming the form and where it is used", async () => {
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["sub", "form1"], height: 2 });
    m.form.findMany.mockResolvedValue([
      { id: "form1", name: "Intent to work" },
      { id: "form2", name: "Other" },
    ]);
    vi.mocked(formTrashBlocker).mockResolvedValueOnce("This form is used by 27W Project Bids. Remove it there before moving it to trash.");
    const result = await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" });
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      error: expect.stringMatching(/"Intent to work".*27W Project Bids/),
    });
    expect(m.form.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          archivedAt: null,
          OR: [{ id: { in: ["p1", "sub", "form1"] } }, { folderPageId: { in: ["p1", "sub", "form1"] } }],
        },
      }),
    );
    expect(trashPage).not.toHaveBeenCalled();
  });

  it("trashes a folder whose forms are not in use", async () => {
    m.form.findMany.mockResolvedValue([{ id: "form1", name: "Free form" }]);
    expect(await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({ ok: true });
    expect(formTrashBlocker).toHaveBeenCalledWith("form1");
    expect(trashPage).toHaveBeenCalled();
  });

  it("refuses a Drive root", async () => {
    m.page.findUnique.mockResolvedValue(page({ kind: "Folder", folderType: "Root" }));
    expect(await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(trashPage).not.toHaveBeenCalled();
  });

  it("answers 404 when the capability table says the actor can't delete the page", async () => {
    vi.mocked(pageCapabilities).mockResolvedValue({ ...CAN, delete: false });
    expect(await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toEqual({
      ok: false,
      status: 404,
      error: "Document not found",
    });
  });

  it("is idempotent for something already in Trash", async () => {
    m.page.findUnique.mockResolvedValue(page({ kind: "Folder", archivedAt: trashedAt }));
    expect(await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({
      ok: true,
      alreadyInTrash: true,
    });
    expect(trashPage).not.toHaveBeenCalled();
  });
});

describe("trashItem: other kinds", () => {
  it("clears partner and public sharing when a project page goes to Trash", async () => {
    m.page.findUnique.mockResolvedValue(page({ workspaceType: "Project", workspaceId: "p9" }));
    await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" });
    expect(trashPage).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ partnerVisible: false, publicVisible: false }) }),
    );
  });

  it("lets only someone the capability table allows trash a My Drive note", async () => {
    m.page.findUnique.mockResolvedValue(page({ workspaceType: "Member", workspaceId: "someone-else" }));
    vi.mocked(pageCapabilities).mockResolvedValue(CANNOT);
    expect(await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({ status: 404 });
    vi.mocked(pageCapabilities).mockResolvedValue(CAN);
    m.page.findUnique.mockResolvedValue(page({ workspaceType: "Member", workspaceId: "u1" }));
    await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" });
    expect(trashPage).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ profileVisible: false, labListing: "None" }) }),
    );
  });

  it("archives a form through the form writer", async () => {
    m.page.findUnique.mockResolvedValue(page({ kind: "Form" }));
    expect(await trashItem({ item: { type: "form", id: "p1" }, userId: "u1" })).toMatchObject({ ok: true });
    expect(setFormArchived).toHaveBeenCalledWith("p1", expect.any(Date), "u1", { request: undefined });
    expect(trashPage).not.toHaveBeenCalled();
  });

  it("refuses to trash a form a feature uses, naming where", async () => {
    m.page.findUnique.mockResolvedValue(page({ kind: "Form" }));
    vi.mocked(formTrashBlocker).mockResolvedValueOnce("This form is used by 27W Project Bids. Remove it there before moving it to trash.");
    const result = await trashItem({ item: { type: "form", id: "p1" }, userId: "u1" });
    expect(result).toMatchObject({ status: 409, error: expect.stringContaining("27W Project Bids") });
    expect(setFormArchived).not.toHaveBeenCalled();
  });

  it("refuses a form the actor can't manage", async () => {
    m.page.findUnique.mockResolvedValue(page({ kind: "Form" }));
    vi.mocked(canManageFormPlacement).mockResolvedValue(false);
    expect(await trashItem({ item: { type: "form", id: "p1" }, userId: "u1" })).toMatchObject({ status: 403 });
  });

  it("trashes a notebook after checking the actor manages it, and refuses a non-empty one on request", async () => {
    m.page.findUnique.mockResolvedValue(page({ kind: "Notebook" }));
    m.page.count.mockResolvedValue(2);
    expect(
      await trashItem({ item: { type: "page", id: "p1" }, userId: "u1", onlyIfEmpty: true }),
    ).toEqual({ ok: false, status: 409, error: "This notebook still has notes." });
    await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" });
    expect(loadManageableNotebook).toHaveBeenCalledWith("p1", "u1", undefined);
    expect(trashPage).toHaveBeenCalledWith(expect.objectContaining({ notebook: true }));
  });

  it("trashes a tab through the notebook so an emptied notebook goes too", async () => {
    m.page.findUnique.mockResolvedValue(page({ parent: { id: "nb", kind: "Notebook" } }));
    await trashItem({ item: { type: "page", id: "p1" }, userId: "u1" });
    expect(trashNote).toHaveBeenCalledWith("p1", "u1", undefined, undefined);
    expect(trashPage).not.toHaveBeenCalled();
  });

  it("trashes a file, clearing partner sharing for a project file", async () => {
    m.projectFile.findUnique.mockResolvedValue({ id: "f1", projectId: "p9", archivedAt: null });
    expect(await trashItem({ item: { type: "file", id: "f1" }, userId: "u1" })).toMatchObject({ ok: true });
    expect(trashFile).toHaveBeenCalledWith(expect.objectContaining({ fileId: "f1", extra: { partnerVisible: false } }));
  });

  it("refuses a file the actor can't edit", async () => {
    m.projectFile.findUnique.mockResolvedValue({ id: "f1", projectId: null, archivedAt: null });
    vi.mocked(canEditFile).mockResolvedValue(false);
    expect(await trashItem({ item: { type: "file", id: "f1" }, userId: "u1" })).toMatchObject({ status: 403 });
    expect(trashFile).not.toHaveBeenCalled();
  });

  it("does not trash agreements or rubrics", async () => {
    expect(await trashItem({ item: { type: "rubric", id: "r1" }, userId: "u1" })).toMatchObject({
      ok: false,
      status: 400,
    });
  });
});

describe("restoreItem", () => {
  const trashedChild = (over: Record<string, unknown> = {}) =>
    page({ archivedAt: trashedAt, parentPageId: "folder", ...over });

  beforeEach(() => m.page.findUnique.mockResolvedValue(trashedChild()));

  it("restores a plain item when its folder is live", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([row("folder")]);
    expect(await restoreItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toEqual({
      ok: true,
      alreadyLive: false,
      restoredFolders: 0,
      rehomedTo: null,
    });
    expect(restorePageSubtree).toHaveBeenCalledTimes(1);
    expect(restorePageSubtree).toHaveBeenCalledWith(expect.objectContaining({ pageId: "p1", rehome: false }));
  });

  it("restores the trashed folder chain above the item, top first, without their other contents", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([
      row("folder", { parentPageId: "grand", archivedAt: trashedAt }),
      row("grand", { archivedAt: trashedAt }),
    ]);

    const result = await restoreItem({ item: { type: "page", id: "p1" }, userId: "u1" });

    expect(result).toMatchObject({ ok: true, restoredFolders: 2, rehomedTo: null });
    expect(vi.mocked(restorePageSubtree).mock.calls.map(([a]) => [a.pageId, a.subtree])).toEqual([
      ["grand", false],
      ["folder", false],
      ["p1", undefined],
    ]);
  });

  it("re-homes the item to the top of its drive when an ancestor can't be restored by the actor", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([row("folder", { archivedAt: trashedAt })]);
    vi.mocked(getPageAccess).mockImplementation(async (_u, id) => (id === "p1" ? edit : view));
    vi.mocked(pageCapabilities).mockResolvedValue(CAN);

    const result = await restoreItem({ item: { type: "page", id: "p1" }, userId: "u1" });

    expect(result).toMatchObject({ ok: true, restoredFolders: 0, rehomedTo: { workspaceType: "Lab", workspaceId: null } });
    expect(restorePageSubtree).toHaveBeenCalledTimes(1);
    expect(restorePageSubtree).toHaveBeenCalledWith(expect.objectContaining({ pageId: "p1", rehome: true }));
  });

  it("re-homes an item whose folder no longer exists", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([]);
    expect(await restoreItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({
      rehomedTo: { workspaceType: "Lab" },
    });
    expect(restorePageSubtree).toHaveBeenCalledWith(expect.objectContaining({ rehome: true }));
  });

  it("re-homes an item whose folder sits in a different drive", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([row("folder", { workspaceType: "Project", workspaceId: "p9" })]);
    expect(await restoreItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({
      rehomedTo: { workspaceType: "Lab" },
    });
  });

  it("restores a file with its trashed folder chain", async () => {
    m.projectFile.findUnique.mockResolvedValue({
      id: "f1",
      projectId: "p9",
      workspaceType: null,
      workspaceId: null,
      folderPageId: "folder",
      archivedAt: trashedAt,
    });
    vi.mocked(loadAncestorChain).mockResolvedValue([
      row("folder", { archivedAt: trashedAt, workspaceType: "Project", workspaceId: "p9" }),
    ]);

    const result = await restoreItem({ item: { type: "file", id: "f1" }, userId: "u1" });

    expect(result).toMatchObject({ ok: true, restoredFolders: 1 });
    expect(restorePageSubtree).toHaveBeenCalledWith(expect.objectContaining({ pageId: "folder", subtree: false }));
    expect(restoreFile).toHaveBeenCalledWith(expect.objectContaining({ fileId: "f1", rehome: false }));
  });

  it("re-homes a file whose folder can't be restored", async () => {
    m.projectFile.findUnique.mockResolvedValue({
      id: "f1",
      projectId: null,
      workspaceType: "Lab",
      workspaceId: null,
      folderPageId: "folder",
      archivedAt: trashedAt,
    });
    vi.mocked(loadAncestorChain).mockResolvedValue([row("folder", { archivedAt: trashedAt })]);
    vi.mocked(getPageAccess).mockResolvedValue(view);

    const result = await restoreItem({ item: { type: "file", id: "f1" }, userId: "u1" });

    expect(result).toMatchObject({ rehomedTo: { workspaceType: "Lab", workspaceId: null } });
    expect(restoreFile).toHaveBeenCalledWith(expect.objectContaining({ rehome: true }));
  });

  it("restores a form and, when re-homed, clears both of its folder links", async () => {
    m.page.findUnique.mockResolvedValue(trashedChild({ kind: "Form" }));
    vi.mocked(loadAncestorChain).mockResolvedValue([row("folder", { archivedAt: trashedAt })]);
    vi.mocked(getPageAccess).mockResolvedValue(view);

    await restoreItem({ item: { type: "form", id: "p1" }, userId: "u1" });

    expect(m.page.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { parentPageId: null } });
    expect(m.form.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { folderPageId: null } });
    expect(setFormArchived).toHaveBeenCalledWith("p1", null, "u1", { request: undefined });
  });

  it("does nothing for an item that isn't in Trash", async () => {
    m.page.findUnique.mockResolvedValue(page());
    expect(await restoreItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({ alreadyLive: true });
    expect(restorePageSubtree).not.toHaveBeenCalled();
  });

  it("refuses an actor who can't edit the item", async () => {
    vi.mocked(pageCapabilities).mockResolvedValue(CANNOT);
    expect(await restoreItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({ status: 403 });
    expect(restorePageSubtree).not.toHaveBeenCalled();
  });

  it("checks access to archived pages", async () => {
    await restoreItem({ item: { type: "page", id: "p1" }, userId: "u1" });
    expect(pageCapabilities).toHaveBeenCalledWith("u1", expect.objectContaining({ id: "p1" }), undefined, {
      includeArchived: true,
      withShare: true,
    });
  });

  it("does not re-home a page out of a trashed limited folder for someone who cannot manage its sharing", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([row("folder", { archivedAt: trashedAt, scopeKind: "Private" })]);
    vi.mocked(getPageAccess).mockImplementation(async (_u, id) => (id === "p1" ? edit : view));
    vi.mocked(pageCapabilities).mockResolvedValue({ ...CAN, share: false });

    expect(await restoreItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({ ok: false, status: 403 });
    expect(restorePageSubtree).not.toHaveBeenCalled();

    vi.mocked(pageCapabilities).mockResolvedValue({ ...CAN, share: true });
    expect(await restoreItem({ item: { type: "page", id: "p1" }, userId: "u1" })).toMatchObject({ ok: true });
    expect(restorePageSubtree).toHaveBeenCalledWith(expect.objectContaining({ pageId: "p1", rehome: true }));
  });

  it("does not re-home a form out of a trashed limited folder for someone who cannot manage its sharing", async () => {
    m.page.findUnique.mockResolvedValue(trashedChild({ kind: "Form" }));
    vi.mocked(loadAncestorChain).mockResolvedValue([row("folder", { archivedAt: trashedAt, scopeKind: "Private" })]);
    vi.mocked(getPageAccess).mockResolvedValue(view);
    vi.mocked(pageCapabilities).mockResolvedValue({ ...CAN, share: false });

    expect(await restoreItem({ item: { type: "form", id: "p1" }, userId: "u1" })).toMatchObject({ ok: false, status: 403 });
    expect(setFormArchived).not.toHaveBeenCalled();

    vi.mocked(pageCapabilities).mockResolvedValue({ ...CAN, share: true });
    expect(await restoreItem({ item: { type: "form", id: "p1" }, userId: "u1" })).toMatchObject({ ok: true });
    expect(setFormArchived).toHaveBeenCalledWith("p1", null, "u1", { request: undefined });
  });

  it("does not re-home a file out of a trashed limited folder for someone who cannot manage its sharing", async () => {
    m.projectFile.findUnique.mockResolvedValue({ id: "f1", workspaceType: "Lab", workspaceId: null, projectId: null, folderPageId: "folder", archivedAt: trashedAt });
    vi.mocked(canEditFile).mockResolvedValue(true);
    vi.mocked(loadAncestorChain).mockResolvedValue([row("folder", { archivedAt: trashedAt, scopeKind: "Private" })]);
    vi.mocked(getPageAccess).mockResolvedValue(view);
    vi.mocked(canManageFileSharing).mockResolvedValue(false);

    expect(await restoreItem({ item: { type: "file", id: "f1" }, userId: "u1" })).toMatchObject({ ok: false, status: 403 });
    expect(restoreFile).not.toHaveBeenCalled();

    vi.mocked(canManageFileSharing).mockResolvedValue(true);
    expect(await restoreItem({ item: { type: "file", id: "f1" }, userId: "u1" })).toMatchObject({ ok: true });
    expect(restoreFile).toHaveBeenCalledWith(expect.objectContaining({ fileId: "f1", rehome: true }));
  });
});

describe("renameItem", () => {
  it("stores the numbered title the resolver returns", async () => {
    vi.mocked(resolveRenameTitle).mockResolvedValue("Plans 2");
    const result = await renameItem({ item: { type: "page", id: "p1" }, userId: "u1", title: " Plans " });
    expect(result).toEqual({ ok: true, title: "Plans 2" });
    expect(resolveRenameTitle).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }), "Plans", "u1", undefined);
    expect(updatePage).toHaveBeenCalledWith(expect.objectContaining({ pageId: "p1", data: { title: "Plans 2", lastEditedById: "u1" } }));
  });

  it("renames a form on both of its rows", async () => {
    m.page.findUnique.mockResolvedValue(page({ kind: "Form" }));
    vi.mocked(resolveRenameTitle).mockResolvedValue("Intake");
    await renameItem({ item: { type: "form", id: "p1" }, userId: "u1", title: "Intake" });
    expect(renameForm).toHaveBeenCalledWith("p1", "Intake", "u1", { request: undefined });
    expect(updatePage).not.toHaveBeenCalled();
  });

  it("numbers a file's title keeping its extension and checks its own folder", async () => {
    m.projectFile.findUnique.mockResolvedValue({
      id: "f1",
      projectId: null,
      workspaceType: "Lab",
      workspaceId: null,
      folderPageId: "fold",
      archivedAt: null,
    });
    vi.mocked(uniqueTitle).mockResolvedValue("report (2).pdf");
    expect(await renameItem({ item: { type: "file", id: "f1" }, userId: "u1", title: "report.pdf" })).toEqual({
      ok: true,
      title: "report (2).pdf",
    });
    expect(uniqueTitle).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "File", parentPageId: "fold", excludeId: "f1" }),
    );
    expect(updateFile).toHaveBeenCalledWith(expect.objectContaining({ data: { title: "report (2).pdf" } }));
  });

  it("refuses an empty title", async () => {
    expect(await renameItem({ item: { type: "page", id: "p1" }, userId: "u1", title: "  " })).toMatchObject({
      status: 400,
    });
  });

  it("answers 404 for a page the actor can't edit and 403 for a file", async () => {
    vi.mocked(canEditPageMetadata).mockResolvedValue(false);
    expect(await renameItem({ item: { type: "page", id: "p1" }, userId: "u1", title: "x" })).toMatchObject({ status: 404 });
    m.projectFile.findUnique.mockResolvedValue({ id: "f1", archivedAt: null, projectId: null });
    vi.mocked(canEditFile).mockResolvedValue(false);
    expect(await renameItem({ item: { type: "file", id: "f1" }, userId: "u1", title: "x" })).toMatchObject({ status: 403 });
  });
});

describe("createItem", () => {
  const create = (over: Record<string, unknown> = {}) =>
    createItem({ userId: "u1", kind: "FreeForm", title: "Untitled", folderId: null, ...over } as never);

  beforeEach(() => {
    vi.mocked(createLabPage).mockResolvedValue({ id: "new" });
    vi.mocked(createProjectPage).mockResolvedValue({ id: "new" });
    vi.mocked(createNote).mockResolvedValue({ id: "new" });
    vi.mocked(createForm).mockResolvedValue({ id: "new" } as never);
    m.page.findUnique.mockResolvedValue({ title: "Untitled 2" });
  });

  it("refuses the top of a group, never defaulting to Lab", async () => {
    expect(await create({ drive: null })).toMatchObject({ ok: false, status: 400 });
    expect(await create({ drive: { workspaceType: "Project", workspaceId: null } })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(createLabPage).not.toHaveBeenCalled();
    expect(createProjectPage).not.toHaveBeenCalled();
  });

  it("creates in a project from the explicit drive and reports the numbered title", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await create({ drive: { workspaceType: "Project", workspaceId: "p1" } })).toEqual({
      ok: true,
      id: "new",
      title: "Untitled 2",
    });
    expect(createProjectPage).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "p1", title: "Untitled", parentPageId: null, kind: "FreeForm" }),
    );
  });

  it("refuses a project the actor isn't on", async () => {
    expect(await create({ drive: { workspaceType: "Project", workspaceId: "p1" } })).toMatchObject({ status: 403 });
    expect(createProjectPage).not.toHaveBeenCalled();
  });

  it("creates in My Drive for its owner only", async () => {
    expect((await create({ drive: { workspaceType: "Member", workspaceId: "u1" } })).ok).toBe(true);
    expect(createNote).toHaveBeenCalledWith("u1", { title: "Untitled", kind: "FreeForm", parentPageId: null });
    expect(await create({ drive: { workspaceType: "Member", workspaceId: "u2" } })).toMatchObject({ status: 403 });
  });

  it("takes the drive from the folder and leaves general access at its default, even in a limited folder", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([row("core", { scopeKind: "Private" })]);
    await create({ folderId: "core", kind: "Folder" });
    const input = vi.mocked(createLabPage).mock.calls[0][0];
    expect(input).toMatchObject({ parentPageId: "core", kind: "Folder" });
    expect(input).not.toHaveProperty("restricted");
  });

  it("refuses a folder the actor can't edit, a non-folder parent and a folder that is too deep", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([row("f")]);
    vi.mocked(getPageAccess).mockResolvedValue(view);
    expect(await create({ folderId: "f" })).toMatchObject({ status: 403 });
    vi.mocked(getPageAccess).mockResolvedValue(edit);
    vi.mocked(loadAncestorChain).mockResolvedValue([row("f", { kind: "FreeForm" })]);
    expect(await create({ folderId: "f" })).toMatchObject({ status: 400 });
    vi.mocked(loadAncestorChain).mockResolvedValue(
      Array.from({ length: 7 }, (_, i) => row(i === 0 ? "f" : `a${i}`, { parentPageId: i === 6 ? null : `a${i + 1}` })),
    );
    expect(await create({ folderId: "f" })).toMatchObject({ status: 400, error: "Folder is too deeply nested" });
    expect(createLabPage).not.toHaveBeenCalled();
  });

  describe("in the Core drive", () => {
    beforeEach(() => {
      vi.mocked(findRoot).mockResolvedValue("core-root");
      vi.mocked(loadAncestorChain).mockResolvedValue([row("core-root", { workspaceType: "Core", folderType: "Root" })]);
    });

    it("creates at the Core top level inside the Core root, in the Core workspace", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      expect(await create({ drive: { workspaceType: "Core", workspaceId: null } })).toMatchObject({ ok: true, id: "new" });
      expect(createLabPage).toHaveBeenCalledWith(
        expect.objectContaining({ parentPageId: "core-root", workspace: "Core", title: "Untitled" }),
      );
    });

    it("takes the Core workspace from a Core folder", async () => {
      vi.mocked(loadAncestorChain).mockResolvedValue([row("hiring", { workspaceType: "Core" })]);
      vi.mocked(isCore).mockResolvedValue(true);
      await create({ folderId: "hiring" });
      expect(createLabPage).toHaveBeenCalledWith(expect.objectContaining({ parentPageId: "hiring", workspace: "Core" }));
    });

    it("refuses someone who cannot edit the Core root, and creates nothing", async () => {
      vi.mocked(getPageAccess).mockResolvedValue(view);
      expect(await create({ drive: { workspaceType: "Core", workspaceId: null } })).toMatchObject({ ok: false, status: 403 });
      expect(createLabPage).not.toHaveBeenCalled();
    });

    it("creates a form in the Core workspace", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      await create({ kind: "Form", drive: { workspaceType: "Core", workspaceId: null }, title: "Intake" });
      expect(createForm).toHaveBeenCalledWith(
        expect.objectContaining({ folderPageId: "core-root", workspace: { workspaceType: "Core", workspaceId: null } }),
        { id: true },
        { request: undefined },
      );
    });
  });

  it("keeps alumni out of the lab Drive", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: true } as never);
    expect(await create({ drive: { workspaceType: "Lab", workspaceId: null } })).toMatchObject({ status: 403 });
    expect(createLabPage).not.toHaveBeenCalled();
  });

  it("creates a form in the drive it was asked for, never defaulting to Lab", async () => {
    await create({ kind: "Form", drive: { workspaceType: "Member", workspaceId: "u1" }, title: "Intake" });
    expect(createForm).toHaveBeenCalledWith(
      { name: "Intake", folderPageId: null, createdById: "u1", workspace: { workspaceType: "Member", workspaceId: "u1" } },
      { id: true },
      { request: undefined },
    );
  });

  it("creates a form in the drive of its folder", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([row("pf", { workspaceType: "Project", workspaceId: "p1" })]);
    await create({ kind: "Form", folderId: "pf", title: "Intake" });
    expect(createForm).toHaveBeenCalledWith(
      expect.objectContaining({ folderPageId: "pf", workspace: { workspaceType: "Project", workspaceId: "p1" } }),
      { id: true },
      { request: undefined },
    );
  });

  it("refuses an empty title and course drives", async () => {
    expect(await create({ title: " ", drive: { workspaceType: "Lab", workspaceId: null } })).toMatchObject({ status: 400 });
    vi.mocked(createLabPage).mockClear();
    expect(
      await create({ drive: { workspaceType: "EducationOffering", workspaceId: "o1" } }),
    ).toMatchObject({ ok: false });
  });
});
