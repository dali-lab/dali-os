import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/space-access.server", async () => (await import("~/lib/__tests__/space-access.mock")).openSpaceMock());
vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      aggregate: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    projectFile: { findMany: vi.fn(), updateMany: vi.fn() },
    form: { update: vi.fn() },
    signingDocument: { count: vi.fn() },
    rubric: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isProjectMember: vi.fn(),
  isLabMember: vi.fn(),
  getUserRoles: vi.fn(),
}));
vi.mock("~/forms/lib/form-access.server", () => ({ canManageFormPlacement: vi.fn() }));
vi.mock("~/forms/lib/form-page.server", () => ({ createForm: vi.fn(), renameForm: vi.fn(), setFormArchived: vi.fn() }));
vi.mock("~/lib/fileAccess.server", () => ({ canEditFile: vi.fn() }));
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
vi.mock("~/lib/offering-manager.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("~/drive/lib/item-access.server", () => ({ pageCapabilities: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/pages.server", () => ({
  MAX_PAGE_DEPTH: 6,
  collectSubtree: vi.fn(),
  createLabPage: vi.fn(),
  createProjectPage: vi.fn(),
}));
vi.mock("~/drive/lib/drive-receivers.server", () => ({ clearTypeIfLeavingRoot: vi.fn() }));
vi.mock("~/drive/lib/drive-roots.server", () => ({ findRoot: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/drive/lib/notebook-access.server", () => ({
  addToNotebook: vi.fn(),
  loadManageableNotebook: vi.fn(),
}));
vi.mock("~/drive/lib/page-names.server", () => ({ uniqueTitle: vi.fn() }));
vi.mock("~/drive/lib/page-ancestry.server", async (importActual) => ({
  ...(await importActual<typeof import("~/drive/lib/page-ancestry.server")>()),
  loadAncestorChain: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isLabMember, getUserRoles } from "~/lib/roles";
import { canManageFormPlacement } from "~/forms/lib/form-access.server";
import { canEditFile } from "~/lib/fileAccess.server";
import { pageCapabilities } from "~/drive/lib/item-access.server";
import { logAuditEvent } from "~/lib/audit";
import { emit } from "~/lib/events/emit.server";
import { collectSubtree, MAX_PAGE_DEPTH } from "~/lib/pages.server";
import { clearTypeIfLeavingRoot } from "~/drive/lib/drive-receivers.server";
import { findRoot } from "~/drive/lib/drive-roots.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { addToNotebook, loadManageableNotebook } from "~/drive/lib/notebook-access.server";
import { loadAncestorChain, type ChainRow } from "~/drive/lib/page-ancestry.server";
import { uniqueTitle } from "~/drive/lib/page-names.server";
import { moveItem } from "~/drive/lib/drive-items.server";
import type { MovePageBody } from "~/drive/lib/drive-move-target";

const m = prisma as any;
const ALL_CAPABILITIES = { view: true, edit: true, organize: true, delete: true, share: true };

const sourcePage = (over: Record<string, unknown> = {}) => ({
  id: "page",
  title: "Plans",
  parentPageId: null,
  workspaceType: "Lab",
  workspaceId: null,
  kind: "FreeForm",
  folderType: null,
  archivedAt: null,
  createdById: "u1",
  partnerVisible: false,
  publicVisible: false,
  projectAsOverview: null,
  projectAsPRD: null,
  ...over,
});

const ancestor = (id: string, parentPageId: string | null, over: Partial<ChainRow> = {}): ChainRow => ({
  id,
  title: id,
  parentPageId,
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

// dest -> mid -> top, nearest first.
const destChain = (over: Partial<ChainRow> = {}) => [
  ancestor("dest", "mid", over),
  ancestor("mid", "top"),
  ancestor("top", null),
];

// A straight chain of n rows: dest at depth n - 1.
const chainDown = (n: number) =>
  Array.from({ length: n }, (_, i) => ancestor(i === 0 ? "dest" : `a${i}`, i === n - 1 ? null : `a${i + 1}`));

const move = (body: Partial<MovePageBody> = {}, extra: Record<string, unknown> = {}) =>
  moveItem({
    item: { type: "page", id: "page" },
    userId: "u1",
    target: {
      folderId: body.parentPageId ?? null,
      beforeId: body.beforeId,
      drive: body.workspaceType ? { workspaceType: body.workspaceType, workspaceId: body.workspaceId ?? null } : null,
    },
    ...extra,
  });

const LAB_TOP_LEVEL = { workspaceType: "Lab", workspaceId: null, parentPageId: null };

const updateCalls = () => m.page.update.mock.calls.map(([arg]: any) => arg);

beforeEach(() => {
  vi.resetAllMocks();
  m.page.findUnique.mockResolvedValue(sourcePage());
  m.page.findMany.mockResolvedValue([]);
  m.page.aggregate.mockResolvedValue({ _max: { position: null } });
  m.page.update.mockImplementation((arg: unknown) => ({ op: "page.update", arg }));
  m.page.updateMany.mockImplementation((arg: unknown) => ({ op: "page.updateMany", arg }));
  m.projectFile.findMany.mockResolvedValue([]);
  m.projectFile.updateMany.mockImplementation((arg: unknown) => ({ op: "projectFile.updateMany", arg }));
  m.signingDocument.count.mockResolvedValue(0);
  m.rubric.count.mockResolvedValue(0);
  m.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(m));
  vi.mocked(emit).mockResolvedValue(undefined);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isLabMember).mockResolvedValue(true);
  vi.mocked(pageCapabilities).mockResolvedValue(ALL_CAPABILITIES);
  vi.mocked(collectSubtree).mockResolvedValue({ ids: [], height: 0 });
  vi.mocked(clearTypeIfLeavingRoot).mockResolvedValue([]);
  vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true } as never);
  vi.mocked(uniqueTitle).mockImplementation(async ({ title }) => title);
  vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never);
  vi.mocked(canManageFormPlacement).mockResolvedValue(true);
  vi.mocked(canEditFile).mockResolvedValue(true);
  vi.mocked(loadAncestorChain).mockResolvedValue(destChain());
});

describe("moveItem: position", () => {
  it("appends with one aggregate and renumbers nobody when no position is requested", async () => {
    m.page.aggregate.mockResolvedValue({ _max: { position: 4 } });

    const result = await move({ parentPageId: "dest" });

    expect(result).toMatchObject({
      ok: true,
      clearedReceivers: [],
      from: LAB_TOP_LEVEL,
      to: { workspaceType: "Lab", workspaceId: null, parentPageId: "dest" },
      workspaceChanged: false,
    });
    expect(m.page.aggregate).toHaveBeenCalledTimes(1);
    expect(m.page.aggregate).toHaveBeenCalledWith({
      where: {
        workspaceType: "Lab",
        workspaceId: null,
        parentPageId: "dest",
        archivedAt: null,
        id: { not: "page" },
      },
      _max: { position: true },
    });
    expect(m.page.findMany).not.toHaveBeenCalled();
    expect(updateCalls()).toEqual([{ where: { id: "page" }, data: { parentPageId: "dest", position: 5 } }]);
  });

  it("puts the page first in an empty destination", async () => {
    await move({ parentPageId: null });
    expect(updateCalls()[0].data).toMatchObject({ parentPageId: null, position: 0 });
  });

  it("rebuilds the destination order around beforeId when a position is requested", async () => {
    m.page.findMany.mockResolvedValue([{ id: "a" }, { id: "page" }, { id: "b" }, { id: "c" }]);

    await move({ parentPageId: null, beforeId: "c" });

    expect(m.page.aggregate).not.toHaveBeenCalled();
    expect(updateCalls().filter((c: any) => c.data.position !== undefined)).toEqual([
      { where: { id: "a" }, data: { position: 0 } },
      { where: { id: "b" }, data: { position: 1 } },
      { where: { id: "page" }, data: { position: 2 } },
      { where: { id: "c" }, data: { position: 3 } },
    ]);
  });

  it("falls back to the end when beforeId is not a sibling", async () => {
    m.page.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);

    await move({ parentPageId: null, beforeId: "elsewhere" });

    const positions = updateCalls()
      .filter((c: any) => c.data.position !== undefined)
      .map((c: any) => c.where.id);
    expect(positions).toEqual(["a", "b", "page"]);
  });
});

describe("moveItem: destination ancestry from one chain", () => {
  it("reads the destination's ancestors with a single query", async () => {
    await move({ parentPageId: "dest" });
    expect(loadAncestorChain).toHaveBeenCalledTimes(1);
    expect(loadAncestorChain).toHaveBeenCalledWith("dest");
    expect(m.page.findUnique).toHaveBeenCalledTimes(1);
  });

  it("does not look up ancestors when moving to the top level", async () => {
    await move({ parentPageId: null });
    expect(loadAncestorChain).not.toHaveBeenCalled();
  });

  it("refuses a folder that would settle past the depth limit", async () => {
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["x"], height: 2 });
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder" }));
    // dest at depth 4: the folder lands at 5 and its height-2 subtree reaches 7.
    vi.mocked(loadAncestorChain).mockResolvedValue(chainDown(5));

    expect(await move({ parentPageId: "dest" })).toEqual({
      ok: false,
      status: 400,
      error: "Folder is too deeply nested",
    });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("allows the same folder one level higher", async () => {
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["x"], height: 2 });
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder" }));
    vi.mocked(loadAncestorChain).mockResolvedValue(chainDown(4));

    expect((await move({ parentPageId: "dest" })).ok).toBe(true);
  });

  it("refuses a broken chain as too deeply nested", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([ancestor("dest", "gone")]);
    expect(await move({ parentPageId: "dest" })).toMatchObject({ ok: false, status: 400 });
  });

  it("refuses to move a page into its own descendant", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([
      ancestor("dest", "mid"),
      ancestor("mid", "page"),
      ancestor("page", null),
    ]);
    expect(await move({ parentPageId: "dest" })).toEqual({
      ok: false,
      status: 400,
      error: "A document can't be moved into its own descendant",
    });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("refuses to move a page into itself", async () => {
    expect(await move({ parentPageId: "page" })).toEqual({
      ok: false,
      status: 400,
      error: "A document can't be moved into itself",
    });
  });

  it("leaves general access alone when the destination sits inside a limited folder", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([
      ancestor("dest", "mid"),
      ancestor("mid", "top", { scopeKind: "Private" }),
      ancestor("top", null),
    ]);
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder" }));
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["c1", "c2"], height: 1 });
    await move({ parentPageId: "dest" });
    expect(updateCalls()[0].data).not.toHaveProperty("linkAccess");
    expect(m.page.updateMany).not.toHaveBeenCalled();
  });

  it("leaves general access alone for a same-workspace move", async () => {
    await move({ parentPageId: "dest" });
    expect(updateCalls()[0].data).not.toHaveProperty("linkAccess");
  });
});

describe("moveItem: refusals keep their precedence", () => {
  it("answers 403 for the source before anything the destination would say", async () => {
    vi.mocked(pageCapabilities).mockResolvedValue({ ...ALL_CAPABILITIES, organize: false, edit: false });
    vi.mocked(loadAncestorChain).mockResolvedValue([]);
    expect(await move({ parentPageId: "dest" })).toEqual({
      ok: false,
      status: 403,
      error: "You can't move this document",
    });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("needs only organize, not share, to move within the same drive", async () => {
    vi.mocked(pageCapabilities).mockResolvedValue({ ...ALL_CAPABILITIES, share: false });
    expect(await move({ parentPageId: "dest" })).toMatchObject({ ok: true, workspaceChanged: false });
  });

  it("needs share as well as organize to move into another drive", async () => {
    vi.mocked(pageCapabilities).mockResolvedValue({ ...ALL_CAPABILITIES, share: false });
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await move({ workspaceType: "Project", workspaceId: "projB", parentPageId: null })).toEqual({
      ok: false,
      status: 403,
      error: "You can't move this document",
    });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("asks the capability table for the page, with sharing, using the request", async () => {
    await move({ parentPageId: "dest" });
    expect(pageCapabilities).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({ id: "page", workspaceType: "Lab" }),
      undefined,
      { withShare: true },
    );
  });

  it("answers 403 for a destination drive the actor can't edit", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ workspaceType: "Project", workspaceId: "proj" }));
    vi.mocked(isLabMember).mockResolvedValue(false);
    expect(await move({ workspaceType: "Lab", parentPageId: null })).toEqual({
      ok: false,
      status: 403,
      error: "You can't move documents into that destination",
    });
  });

  it("answers 404 for a missing destination folder once the checks before it pass", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([]);
    expect(await move({ parentPageId: "dest" })).toEqual({ ok: false, status: 404, error: "Folder not found" });
  });

  it("takes the destination drive from the folder it lands in", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(loadAncestorChain).mockResolvedValue(destChain({ workspaceType: "Project", workspaceId: "p" }));

    const result = await move({ parentPageId: "dest" });

    expect(result).toMatchObject({
      ok: true,
      workspaceChanged: true,
      to: { workspaceType: "Project", workspaceId: "p", parentPageId: "dest" },
    });
    expect(updateCalls()[0].data).toMatchObject({ workspaceType: "Project", workspaceId: "p", parentPageId: "dest" });
  });

  it("refuses a drive that disagrees with the destination folder", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue(destChain({ workspaceType: "Project", workspaceId: "p" }));
    expect(await move({ parentPageId: "dest", workspaceType: "Lab" })).toEqual({
      ok: false,
      status: 400,
      error: "That folder isn't in that drive",
    });
  });

  it("answers 404 for an archived destination folder", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue(destChain({ archivedAt: new Date() }));
    expect(await move({ parentPageId: "dest" })).toMatchObject({ status: 404 });
  });

  it("answers 400 for a destination that is not a folder", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue(destChain({ kind: "FreeForm" }));
    expect(await move({ parentPageId: "dest" })).toMatchObject({ status: 400 });
  });

  it("answers 403 when the viewer can't edit the destination folder", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as never);
    expect(await move({ parentPageId: "dest" })).toEqual({
      ok: false,
      status: 403,
      error: "You can't put things in that folder",
    });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("checks the destination folder's access once, by id", async () => {
    await move({ parentPageId: "dest" });
    expect(getPageAccess).toHaveBeenCalledTimes(1);
    expect(getPageAccess).toHaveBeenCalledWith("u1", "dest", undefined);
  });

  it("refuses a Core folder holding agreements or rubrics a trip out of Core", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder", workspaceType: "Core" }));
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["child"], height: 1 });
    m.signingDocument.count.mockResolvedValue(1);
    vi.mocked(isCore).mockResolvedValue(true);

    const result = await move({ workspaceType: "Project", workspaceId: "proj", parentPageId: null });

    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(m.signingDocument.count).toHaveBeenCalledWith({
      where: { folderPageId: { in: ["page", "child"] }, archivedAt: null },
    });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("lets a Lab folder with no agreements leave Lab", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder" }));
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["child"], height: 1 });
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await move({ workspaceType: "Project", workspaceId: "proj", parentPageId: null })).toMatchObject({ ok: true });
    expect(m.signingDocument.count).not.toHaveBeenCalled();
  });

  it("writes nothing when the source is a root folder", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ folderType: "Root" }));
    expect(await move({ parentPageId: null })).toMatchObject({ ok: false, status: 400 });
    expect(m.$transaction).not.toHaveBeenCalled();
  });
});

describe("moveItem: crossing a limited folder", () => {
  const limitedHome = [ancestor("home", null, { scopeKind: "Private" })];
  const chains = (by: Record<string, ChainRow[]>) =>
    vi.mocked(loadAncestorChain).mockImplementation(async (id) => by[id] ?? []);
  const NO_SHARE = { ...ALL_CAPABILITIES, share: false };
  const refused = { ok: false, status: 403, error: "You can't move this document" };

  beforeEach(() => m.page.findUnique.mockResolvedValue(sourcePage({ parentPageId: "home" })));

  it("needs share as well as organize to move a page out to the top of the same drive", async () => {
    chains({ home: limitedHome });
    vi.mocked(pageCapabilities).mockResolvedValue(NO_SHARE);
    expect(await move({ parentPageId: null })).toEqual(refused);
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("needs share to move a page out into an ordinary folder", async () => {
    chains({ home: limitedHome, dest: destChain() });
    vi.mocked(pageCapabilities).mockResolvedValue(NO_SHARE);
    expect(await move({ parentPageId: "dest" })).toEqual(refused);
  });

  it("needs share to move a page from an ordinary folder into a limited one", async () => {
    chains({ home: [ancestor("home", null)], dest: destChain({ scopeKind: "Private" }) });
    vi.mocked(pageCapabilities).mockResolvedValue(NO_SHARE);
    expect(await move({ parentPageId: "dest" })).toEqual(refused);
  });

  it("needs share to move between two different limited folders, and from an inner one to the outer", async () => {
    vi.mocked(pageCapabilities).mockResolvedValue(NO_SHARE);
    chains({ home: limitedHome, dest: destChain({ scopeKind: "Private" }) });
    expect(await move({ parentPageId: "dest" })).toEqual(refused);
    chains({ home: [ancestor("home", "dest", { scopeKind: "Private" }), ...destChain({ scopeKind: "Private" })], dest: destChain({ scopeKind: "Private" }) });
    expect(await move({ parentPageId: "dest" })).toEqual(refused);
  });

  it("needs only organize to move within the same limited folder", async () => {
    chains({ home: [ancestor("home", "dest"), ...destChain({ scopeKind: "Private" })], dest: destChain({ scopeKind: "Private" }) });
    vi.mocked(pageCapabilities).mockResolvedValue(NO_SHARE);
    expect(await move({ parentPageId: "dest" })).toMatchObject({ ok: true });
  });

  it("lets someone with share move a page out, when they may also edit the drive it lands in", async () => {
    chains({ home: limitedHome });
    expect(await move({ parentPageId: null })).toMatchObject({ ok: true });
    vi.mocked(isLabMember).mockResolvedValue(false);
    expect(await move({ parentPageId: null })).toEqual({
      ok: false,
      status: 403,
      error: "You can't move documents into that destination",
    });
  });

  it("needs share to move a form out of a limited folder, as for a page", async () => {
    chains({ home: limitedHome });
    m.page.findUnique.mockResolvedValue(sourcePage({ parentPageId: "home", kind: "Form" }));
    vi.mocked(pageCapabilities).mockResolvedValue(NO_SHARE);
    expect(await move({ parentPageId: null })).toEqual({ ok: false, status: 403, error: "You can't move this form" });
    expect(m.$transaction).not.toHaveBeenCalled();

    vi.mocked(pageCapabilities).mockResolvedValue(ALL_CAPABILITIES);
    expect(await move({ parentPageId: null })).toMatchObject({ ok: true });
  });

  it("moves a form within the same limited folder on the form's own manage check", async () => {
    chains({ home: [ancestor("home", "dest"), ...destChain({ scopeKind: "Private" })], dest: destChain({ scopeKind: "Private" }) });
    m.page.findUnique.mockResolvedValue(sourcePage({ parentPageId: "home", kind: "Form" }));
    expect(await move({ parentPageId: "dest" })).toMatchObject({ ok: true });
    expect(pageCapabilities).not.toHaveBeenCalled();
  });
});

describe("moveItem: notebooks", () => {
  it("adds a document to a notebook parent without moving it", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([ancestor("dest", null, { kind: "Notebook" })]);

    const result = await move({ parentPageId: "dest" });

    expect(result).toMatchObject({ ok: true, clearedReceivers: [], from: LAB_TOP_LEVEL });
    expect(addToNotebook).toHaveBeenCalledWith("page", "dest", "u1");
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("files into a notebook in another drive without asking about that drive, since the notebook checks the actor", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ workspaceType: "Project", workspaceId: "p1" }));
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isLabMember).mockResolvedValue(false);
    vi.mocked(loadAncestorChain).mockResolvedValue([ancestor("dest", null, { kind: "Notebook" })]);

    expect(await move({ parentPageId: "dest" })).toMatchObject({ ok: true, workspaceChanged: true });
    expect(addToNotebook).toHaveBeenCalledWith("page", "dest", "u1");
  });

  it("only takes documents into a notebook", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder" }));
    vi.mocked(loadAncestorChain).mockResolvedValue([ancestor("dest", null, { kind: "Notebook" })]);
    expect(await move({ parentPageId: "dest" })).toMatchObject({ ok: false, status: 400 });
    expect(addToNotebook).not.toHaveBeenCalled();
  });
});

describe("moveItem: leaving a notebook", () => {
  const tab = () =>
    sourcePage({ parent: { id: "nb1", kind: "Notebook", archivedAt: null } });

  it("needs manage authority on the notebook to move a tab out", async () => {
    m.page.findUnique.mockResolvedValue(tab());
    await move({ parentPageId: null });
    expect(loadManageableNotebook).toHaveBeenCalledWith("nb1", "u1", undefined);
  });

  it("refuses with the notebook's error when the actor cannot manage it", async () => {
    m.page.findUnique.mockResolvedValue(tab());
    vi.mocked(loadManageableNotebook).mockRejectedValue(Object.assign(new Error("no"), { status: 403 }));
    expect(await move({ parentPageId: null })).toEqual({ ok: false, status: 403, error: "no" });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("does not ask when the tab stays in its notebook or the notebook is trashed", async () => {
    m.page.findUnique.mockResolvedValue(tab());
    vi.mocked(loadAncestorChain).mockResolvedValue([ancestor("nb1", null, { kind: "Notebook" })]);
    await move({ parentPageId: "nb1" });
    m.page.findUnique.mockResolvedValue(
      sourcePage({ parent: { id: "nb1", kind: "Notebook", archivedAt: new Date() } }),
    );
    await move({ parentPageId: null });
    expect(loadManageableNotebook).not.toHaveBeenCalled();
  });

  it("does not ask for a page that is not in a notebook", async () => {
    await move({ parentPageId: null });
    expect(loadManageableNotebook).not.toHaveBeenCalled();
  });
});

describe("moveItem: cross-workspace move", () => {
  const toProject = { workspaceType: "Project" as const, workspaceId: "proj", parentPageId: null };

  beforeEach(() => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder" }));
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["child", "grandchild"], height: 2 });
    m.projectFile.findMany.mockResolvedValue([{ id: "file1" }]);
  });

  it("rewrites the whole subtree and its files in one transaction, then audits", async () => {
    const result = await move(toProject);

    expect(result.ok).toBe(true);
    expect(m.$transaction).toHaveBeenCalledTimes(1);
    const order = [m.page.update, m.page.updateMany, m.projectFile.updateMany, vi.mocked(emit)].map(
      (fn) => fn.mock.invocationCallOrder[0],
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "document.moved",
      entityId: "page",
      actor: { kind: "member", userId: "u1" },
      data: {
        fromWorkspaceType: "Lab",
        fromWorkspaceId: null,
        toWorkspaceType: "Project",
        toWorkspaceId: "proj",
        fromParentPageId: null,
        toParentPageId: null,
        descendants: 2,
        files: 1,
      },
      request: undefined,
    });
    expect(m.page.updateMany.mock.calls[0][0].where).toEqual({ id: { in: ["child", "grandchild"] } });
    expect(m.projectFile.findMany).toHaveBeenCalledWith({
      where: { folderPageId: { in: ["page", "child", "grandchild"] } },
      select: { id: true },
    });
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "page.move-workspace",
        metadata: expect.objectContaining({ descendantCount: 2, fileCount: 1 }),
      }),
    );
  });

  it("asks which receivers it cleared for the folders it moved", async () => {
    vi.mocked(clearTypeIfLeavingRoot).mockResolvedValue(["page"]);
    expect(await move(toProject)).toMatchObject({ ok: true, clearedReceivers: ["page"], from: LAB_TOP_LEVEL });
    expect(clearTypeIfLeavingRoot).toHaveBeenCalledWith(["page", "child", "grandchild"], "u1");
  });

  it("does not audit a same-workspace move", async () => {
    await move({ parentPageId: null });
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("emits no document.moved for a reorder under the same parent", async () => {
    await move({ parentPageId: null });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits document.moved when the page changes parent inside its workspace", async () => {
    m.page.findUnique.mockResolvedValueOnce(sourcePage({ parentPageId: "old-folder" }));
    await move({ parentPageId: null });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      type: "document.moved",
      data: { fromParentPageId: "old-folder", toParentPageId: null },
    });
  });

  it("runs the reorder transaction with a longer timeout", async () => {
    await move({ parentPageId: null });
    expect(m.$transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 15_000 });
  });

  it("reports where the page was, so a caller can move it back", async () => {
    m.page.findUnique.mockResolvedValue(
      sourcePage({ parentPageId: "old-folder", workspaceType: "Project", workspaceId: "p9" }),
    );
    expect(await move(toProject)).toMatchObject({
      ok: true,
      from: { workspaceType: "Project", workspaceId: "p9", parentPageId: "old-folder" },
    });
  });

  it("refuses when the actor can't edit in the destination workspace", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(await move(toProject)).toMatchObject({ ok: false, status: 403 });
    expect(m.$transaction).not.toHaveBeenCalled();
  });
});

describe("moveItem: names", () => {
  it("numbers the title instead of refusing when the destination already holds the name", async () => {
    vi.mocked(uniqueTitle).mockResolvedValue("Plans 2");

    const result = await move({ parentPageId: "dest" });

    expect(result).toMatchObject({ ok: true, renamedTo: "Plans 2" });
    expect(updateCalls()[0].data).toMatchObject({ parentPageId: "dest", title: "Plans 2" });
    expect(uniqueTitle).toHaveBeenCalledWith({
      workspaceType: "Lab",
      workspaceId: null,
      parentPageId: "dest",
      kind: "FreeForm",
      title: "Plans",
      excludeId: "page",
    });
  });

  it("reports no rename when the name was free", async () => {
    expect(await move({ parentPageId: "dest" })).toMatchObject({ ok: true, renamedTo: null });
    expect(updateCalls()[0].data).not.toHaveProperty("title");
  });

  it("checks the destination workspace for a cross-workspace move", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await move({ parentPageId: null, workspaceType: "Project", workspaceId: "projA" });
    expect(uniqueTitle).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Project", workspaceId: "projA", parentPageId: null }),
    );
  });

  it("does not check a reorder inside the folder it already sits in", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ parentPageId: "dest" }));
    await move({ parentPageId: "dest" });
    expect(uniqueTitle).not.toHaveBeenCalled();
  });
});

describe("moveItem: drive destinations", () => {
  it("refuses a project or course top level given without an id", async () => {
    expect(await move({ workspaceType: "Project", workspaceId: null, parentPageId: null })).toMatchObject({
      ok: false,
      status: 400,
      error: expect.stringContaining("Open a project or course"),
    });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("refuses to move something into My Drive from another drive", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue(destChain({ workspaceType: "Member", workspaceId: "u1" }));
    expect(await move({ parentPageId: "dest" })).toEqual({
      ok: false,
      status: 400,
      error: "Nothing can be moved into My Drive",
    });
  });

  it("lets a note move within My Drive", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ workspaceType: "Member", workspaceId: "u1" }));
    vi.mocked(loadAncestorChain).mockResolvedValue(destChain({ workspaceType: "Member", workspaceId: "u1" }));
    expect(await move({ parentPageId: "dest" })).toMatchObject({ ok: true, workspaceChanged: false });
  });

  it("moves a My Drive page to the Lab top level as a re-scope", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ workspaceType: "Member", workspaceId: "u1" }));
    const result = await move({ workspaceType: "Lab", parentPageId: null });
    expect(result).toMatchObject({ ok: true, workspaceChanged: true, to: { workspaceType: "Lab", workspaceId: null } });
    expect(updateCalls()[0].data).toMatchObject({
      workspaceType: "Lab",
      workspaceId: null,
      profileVisible: false,
      linkAccess: "Inherit",
      linkPermission: "View",
    });
  });

  it("moves a page from one project to another at the top level", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ workspaceType: "Project", workspaceId: "projA" }));
    vi.mocked(isCore).mockResolvedValue(true);
    const result = await move({ workspaceType: "Project", workspaceId: "projB", parentPageId: null });
    expect(result).toMatchObject({ ok: true, workspaceChanged: true, to: { workspaceId: "projB", parentPageId: null } });
    expect(updateCalls()[0].data).toMatchObject({ workspaceType: "Project", workspaceId: "projB", linkAccess: "Inherit" });
  });

  it("moves an Inherit page into another drive's folder and keeps it following that folder", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ workspaceType: "Project", workspaceId: "projA" }));
    vi.mocked(loadAncestorChain).mockResolvedValue(destChain({ workspaceType: "Lab" }));
    await move({ parentPageId: "dest", workspaceType: "Lab", workspaceId: null });
    expect(updateCalls()[0].data).toMatchObject({ workspaceType: "Lab", parentPageId: "dest", linkAccess: "Inherit", linkPermission: "View" });
  });

  it("gives a moved form back the explicit default for its new drive, never Inherit", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Form", workspaceType: "Project", workspaceId: "projA" }));
    vi.mocked(isCore).mockResolvedValue(true);
    await move({ workspaceType: "Lab", workspaceId: null, parentPageId: null });
    expect(updateCalls()[0].data).toMatchObject({ linkAccess: "LabMembers", linkPermission: "Edit" });
  });

  it("moves a folder to the top level of its own drive", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder", parentPageId: "dest" }));
    const result = await move({ parentPageId: null });
    expect(result).toMatchObject({ ok: true, workspaceChanged: false, to: { parentPageId: null } });
    expect(updateCalls()[0].data).toMatchObject({ parentPageId: null });
  });
});

describe("moveItem: trashed contents travel with a folder", () => {
  it("collects archived descendants and files too", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder" }));
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["live", "trashed"], height: 1 });
    m.projectFile.findMany.mockResolvedValue([{ id: "f-live" }, { id: "f-trashed" }]);

    const result = await move({ workspaceType: "Project", workspaceId: "proj", parentPageId: null });

    expect(collectSubtree).toHaveBeenCalledWith("page", { includeArchived: true });
    expect(m.projectFile.findMany).toHaveBeenCalledWith({
      where: { folderPageId: { in: ["page", "live", "trashed"] } },
      select: { id: true },
    });
    expect(m.page.updateMany.mock.calls[0][0].where).toEqual({ id: { in: ["live", "trashed"] } });
    expect(m.projectFile.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: { in: ["f-live", "f-trashed"] } },
      data: { projectId: "proj", workspaceType: null, workspaceId: null },
    });
    expect(result).toMatchObject({ descendants: 2, files: 2 });
  });
});

describe("moveItem: forms", () => {
  const formPage = (over: Record<string, unknown> = {}) =>
    sourcePage({ kind: "Form", workspaceType: "Member", workspaceId: "u1", parentPageId: "sub", ...over });
  const moveForm = (body: Partial<MovePageBody>) =>
    moveItem({
      item: { type: "form", id: "page" },
      userId: "u1",
      target: {
        folderId: body.parentPageId ?? null,
        drive: body.workspaceType ? { workspaceType: body.workspaceType, workspaceId: body.workspaceId ?? null } : null,
      },
    });

  it("keeps a form at the top of My Drive in My Drive", async () => {
    m.page.findUnique.mockResolvedValue(formPage());

    const result = await moveForm({ parentPageId: null });

    expect(result).toMatchObject({ ok: true, workspaceChanged: false, to: { workspaceType: "Member", workspaceId: "u1" } });
    expect(updateCalls()[0].data).toEqual({ parentPageId: null, position: 0 });
    expect(m.form.update).toHaveBeenCalledWith({ where: { id: "page" }, data: { folderPageId: null } });
  });

  it("keeps a project form at the project's top level", async () => {
    m.page.findUnique.mockResolvedValue(formPage({ workspaceType: "Project", workspaceId: "p1" }));
    const result = await moveForm({ parentPageId: null });
    expect(result).toMatchObject({ ok: true, to: { workspaceType: "Project", workspaceId: "p1", parentPageId: null } });
  });

  it("emits form.moved with the new folder", async () => {
    m.page.findUnique.mockResolvedValue(formPage({ workspaceType: "Lab", workspaceId: null }));
    await moveForm({ parentPageId: "dest" });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ type: "form.moved", data: { folderPageId: "dest" } });
    expect(m.form.update).toHaveBeenCalledWith({ where: { id: "page" }, data: { folderPageId: "dest" } });
  });

  it("refuses a folder the actor can't edit", async () => {
    m.page.findUnique.mockResolvedValue(formPage({ workspaceType: "Lab", workspaceId: null }));
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as never);
    expect(await moveForm({ parentPageId: "dest" })).toMatchObject({ ok: false, status: 403 });
    expect(m.form.update).not.toHaveBeenCalled();
  });

  it("refuses an actor who can't manage the form", async () => {
    m.page.findUnique.mockResolvedValue(formPage());
    vi.mocked(canManageFormPlacement).mockResolvedValue(false);
    expect(await moveForm({ parentPageId: null })).toEqual({
      ok: false,
      status: 403,
      error: "You can't move this form",
    });
  });

  it("re-scopes a form moved into another drive's folder", async () => {
    m.page.findUnique.mockResolvedValue(formPage());
    vi.mocked(loadAncestorChain).mockResolvedValue(destChain());
    const result = await moveForm({ parentPageId: "dest" });
    expect(result).toMatchObject({ ok: true, workspaceChanged: true });
    expect(updateCalls()[0].data).toMatchObject({ workspaceType: "Lab", workspaceId: null, parentPageId: "dest" });
  });
});

describe("moveItem: items stay under their typed root", () => {
  const chains = (byId: Record<string, ChainRow[]>) =>
    vi.mocked(loadAncestorChain).mockImplementation(async (id: string) => byId[id] ?? []);
  const mentorship = [
    ancestor("notebooks", "mroot", { folderType: "MentorNotebooks" }),
    ancestor("mroot", null, { title: "Mentorship", folderType: "Root" }),
  ];
  const core = [ancestor("core-sub", "croot"), ancestor("croot", null, { title: "Core", folderType: "Root" })];
  const general = [ancestor("general", null)];

  it("refuses a Mentorship notebook moving to a General folder", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Notebook", parentPageId: "notebooks" }));
    chains({ notebooks: mentorship, general });

    const result = await move({ parentPageId: "general" });

    expect(result).toEqual({ ok: false, status: 400, error: "Mentorship items stay in Mentorship" });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a Core folder moving to the top of a project", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder", parentPageId: "core-sub" }));
    chains({ "core-sub": core });
    vi.mocked(isCore).mockResolvedValue(true);

    const result = await move({ parentPageId: null, workspaceType: "Project", workspaceId: "proj" });

    expect(result).toEqual({ ok: false, status: 400, error: "Core items stay in Core" });
  });

  it("allows a move to another folder under the same root", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder", parentPageId: "core-sub" }));
    chains({ "core-sub": core, other: [ancestor("other", "croot"), ...core.slice(1)] });

    const result = await move({ parentPageId: "other" });

    expect(result.ok).toBe(true);
  });

  it("does not restrict a page that is not under a root", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ parentPageId: "general" }));
    chains({ general, "core-sub": core });

    const result = await move({ parentPageId: "core-sub" });

    expect(result.ok).toBe(true);
  });
});

describe("moveItem: typed folders stay in their workspace", () => {
  it("refuses a typed folder moving to another workspace", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder", folderType: "Agreements" }));

    const result = await move({ parentPageId: null, workspaceType: "Project", workspaceId: "proj" });

    expect(result).toEqual({ ok: false, status: 400, error: "System folders stay in their drive" });
  });

  it("lets a typed folder be reordered inside its workspace", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ kind: "Folder", folderType: "Agreements" }));

    const result = await move({ parentPageId: "dest" });

    expect(result.ok).toBe(true);
  });
});

describe("moveItem: between Lab and Core", () => {
  const inCore = (over: Partial<ChainRow> = {}) => [ancestor("core-root", null, { workspaceType: "Core", folderType: "Root", ...over })];

  beforeEach(() => {
    vi.mocked(findRoot).mockResolvedValue("core-root");
    vi.mocked(loadAncestorChain).mockResolvedValue(inCore());
    vi.mocked(isCore).mockResolvedValue(true);
  });

  it("moves a Lab page into the Core root when the viewer is Core, and says the workspace changed", async () => {
    const result = await move({ workspaceType: "Core", workspaceId: null, parentPageId: null });
    expect(result).toMatchObject({
      ok: true,
      workspaceChanged: true,
      from: LAB_TOP_LEVEL,
      to: { workspaceType: "Core", workspaceId: null, parentPageId: "core-root" },
    });
    expect(updateCalls()[0].data).toMatchObject({ parentPageId: "core-root", workspaceType: "Core", workspaceId: null, linkAccess: "Inherit" });
  });

  it("files a top-level move into Core under the Core root, never beside it", async () => {
    await move({ workspaceType: "Core", workspaceId: null, parentPageId: null });
    expect(findRoot).toHaveBeenCalledWith("core");
    expect(getPageAccess).toHaveBeenCalledWith("u1", "core-root", undefined);
  });

  it("refuses to move into Core for someone who is not Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(await move({ workspaceType: "Core", workspaceId: null, parentPageId: null })).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a folder in Core the viewer cannot edit", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as never);
    expect(await move({ parentPageId: "core-root" })).toMatchObject({ ok: false, status: 403 });
  });

  it("moves a Core page out to Lab, a cross-drive move that clears nothing it should keep", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ workspaceType: "Core", parentPageId: "core-root" }));
    vi.mocked(loadAncestorChain).mockImplementation(async (id: string) =>
      id === "core-root" ? inCore() : [ancestor("lab-folder", null)],
    );
    const result = await move({ parentPageId: "lab-folder" });
    expect(result).toMatchObject({
      ok: true,
      workspaceChanged: true,
      from: { workspaceType: "Core", workspaceId: null, parentPageId: "core-root" },
      to: { workspaceType: "Lab", workspaceId: null, parentPageId: "lab-folder" },
    });
    expect(updateCalls()[0].data).toMatchObject({ workspaceType: "Lab", workspaceId: null });
  });

  it("refuses to move the Core root itself", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ workspaceType: "Core", folderType: "Root", kind: "Folder" }));
    vi.mocked(loadAncestorChain).mockResolvedValue([ancestor("lab-folder", null)]);
    expect(await move({ parentPageId: "lab-folder" })).toMatchObject({ ok: false, status: 400, error: "Drive roots can't be moved" });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("keeps the Hiring folder in the Core drive but lets it move within Core", async () => {
    m.page.findUnique.mockResolvedValue(
      sourcePage({ workspaceType: "Core", kind: "Folder", processType: "HiringCycle", processId: "hiring", parentPageId: "core-root" }),
    );
    vi.mocked(loadAncestorChain).mockImplementation(async (id: string) =>
      id === "core-root" ? inCore() : [ancestor("lab-folder", null)],
    );
    expect(await move({ parentPageId: "lab-folder" })).toMatchObject({
      ok: false,
      status: 400,
      error: "System folders stay in their drive",
    });
    vi.mocked(loadAncestorChain).mockResolvedValue(inCore());
    expect(await move({ parentPageId: "core-root" })).toMatchObject({ ok: true, workspaceChanged: false });
  });

  it("keeps Mentorship items out of Core", async () => {
    m.page.findUnique.mockResolvedValue(sourcePage({ parentPageId: "m-root" }));
    vi.mocked(loadAncestorChain).mockImplementation(async (id: string) =>
      id === "m-root" ? [ancestor("m-root", null, { folderType: "Root" })] : inCore(),
    );
    expect(await move({ parentPageId: "core-root" })).toMatchObject({ ok: false, status: 400 });
  });
});
