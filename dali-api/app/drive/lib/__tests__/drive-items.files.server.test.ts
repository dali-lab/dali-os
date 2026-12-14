import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/space-access.server", async () => (await import("~/lib/__tests__/space-access.mock")).openSpaceMock());
vi.mock("~/lib/db.server", () => ({
  prisma: {
    projectFile: { findUnique: vi.fn() },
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
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn(), isUnderGoverningScope: vi.fn() }));
vi.mock("~/drive/lib/notebook-access.server", () => ({ addToNotebook: vi.fn(), loadManageableNotebook: vi.fn() }));
vi.mock("~/drive/lib/page-names.server", () => ({ uniqueTitle: vi.fn() }));
vi.mock("~/drive/lib/page-ancestry.server", async (importActual) => ({
  ...(await importActual<typeof import("~/drive/lib/page-ancestry.server")>()),
  loadAncestorChain: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember, isLabMember } from "~/lib/roles";
import { canEditFile, canManageFileSharing } from "~/lib/fileAccess.server";
import { moveFile } from "~/drive/lib/file-lifecycle.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { uniqueTitle } from "~/drive/lib/page-names.server";
import { loadAncestorChain, type ChainRow } from "~/drive/lib/page-ancestry.server";
import { logAuditEvent } from "~/lib/audit";
import { moveItem, type Drive } from "~/drive/lib/drive-items.server";

const m = prisma as any;

const labFile = (over: Record<string, unknown> = {}) => ({
  id: "file",
  title: "report.pdf",
  projectId: null,
  workspaceType: "Lab",
  workspaceId: null,
  folderPageId: null,
  linkAccess: null,
  linkPermission: null,
  archivedAt: null,
  ...over,
});
const myFile = labFile({ workspaceType: "Member", workspaceId: "u1" });
const projectFile = labFile({ projectId: "projA", workspaceType: null });

const folder = (id: string, over: Partial<ChainRow> = {}): ChainRow => ({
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

const moveFileTo = (folderId: string | null, drive?: Drive) =>
  moveItem({ item: { type: "file", id: "file" }, userId: "u1", target: { folderId, drive } });

const writtenData = () => vi.mocked(moveFile).mock.calls[0][0].data;

beforeEach(() => {
  vi.resetAllMocks();
  m.projectFile.findUnique.mockResolvedValue(labFile());
  vi.mocked(canEditFile).mockResolvedValue(true);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  vi.mocked(isLabMember).mockResolvedValue(true);
  vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true } as never);
  vi.mocked(uniqueTitle).mockImplementation(async ({ title }) => title);
  vi.mocked(loadAncestorChain).mockResolvedValue([]);
});

describe("moveItem: files change scope with their folder", () => {
  it("rewrites a My Drive file's scope when it moves into a Lab folder", async () => {
    m.projectFile.findUnique.mockResolvedValue(myFile);
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("labFolder")]);

    const result = await moveFileTo("labFolder");

    expect(result).toMatchObject({
      ok: true,
      workspaceChanged: true,
      from: { workspaceType: "Member", workspaceId: "u1", parentPageId: null },
      to: { workspaceType: "Lab", workspaceId: null, parentPageId: "labFolder" },
    });
    expect(moveFile).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: "file",
        folderPageId: "labFolder",
        data: { projectId: null, workspaceType: "Lab", workspaceId: null },
      }),
    );
  });

  it("puts a My Drive file at the top level of Lab when given the Lab drive", async () => {
    m.projectFile.findUnique.mockResolvedValue(myFile);

    const result = await moveFileTo(null, { workspaceType: "Lab", workspaceId: null });

    expect(result).toMatchObject({ ok: true, workspaceChanged: true, to: { workspaceType: "Lab", parentPageId: null } });
    expect(writtenData()).toEqual({ projectId: null, workspaceType: "Lab", workspaceId: null });
  });

  it("moves a file from project A into a folder of project B and clears partner sharing", async () => {
    m.projectFile.findUnique.mockResolvedValue(projectFile);
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("bFolder", { workspaceType: "Project", workspaceId: "projB" })]);

    const result = await moveFileTo("bFolder");

    expect(result).toMatchObject({ ok: true, from: { workspaceType: "Project", workspaceId: "projA" } });
    expect(writtenData()).toEqual({
      projectId: "projB",
      workspaceType: null,
      workspaceId: null,
      partnerVisible: false,
    });
  });

  it("moves a project file to the Lab top level", async () => {
    m.projectFile.findUnique.mockResolvedValue(projectFile);
    const result = await moveFileTo(null, { workspaceType: "Lab", workspaceId: null });
    expect(result.ok).toBe(true);
    expect(writtenData()).toMatchObject({ projectId: null, workspaceType: "Lab", workspaceId: null, partnerVisible: false });
  });

  it("clears the session link when a file leaves a course", async () => {
    m.projectFile.findUnique.mockResolvedValue(labFile({ workspaceType: "EducationOffering", workspaceId: "off1" }));
    await moveFileTo(null, { workspaceType: "Lab", workspaceId: null });
    expect(writtenData()).toMatchObject({ workspaceType: "Lab", sessionId: null });
  });

  it("changes only the folder inside a drive", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("other")]);
    const result = await moveFileTo("other");
    expect(result).toMatchObject({ ok: true, workspaceChanged: false });
    expect(writtenData()).toEqual({});
    expect(moveFile).toHaveBeenCalledWith(expect.objectContaining({ folderPageId: "other" }));
  });

  it("moves a file to the top level of the drive it is in", async () => {
    m.projectFile.findUnique.mockResolvedValue(labFile({ folderPageId: "old" }));
    const result = await moveFileTo(null);
    expect(result).toMatchObject({ ok: true, to: { workspaceType: "Lab", parentPageId: null } });
    expect(moveFile).toHaveBeenCalledWith(expect.objectContaining({ folderPageId: null }));
  });

  it("does nothing when the file is already there", async () => {
    expect(await moveFileTo(null)).toMatchObject({ ok: true, workspaceChanged: false });
    expect(moveFile).not.toHaveBeenCalled();
  });

  it("numbers the title when the destination holds the name, keeping the extension", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("other")]);
    vi.mocked(uniqueTitle).mockResolvedValue("report (2).pdf");

    const result = await moveFileTo("other");

    expect(result).toMatchObject({ ok: true, renamedTo: "report (2).pdf" });
    expect(writtenData()).toEqual({ title: "report (2).pdf" });
    expect(uniqueTitle).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "File", title: "report.pdf", parentPageId: "other", excludeId: "file" }),
    );
  });
});

describe("moveItem: a file crossing a limited folder", () => {
  const limited = [folder("home", { scopeKind: "Private" })];
  const refused = { ok: false, status: 403, error: "You can't move this file" };

  beforeEach(() => {
    m.projectFile.findUnique.mockResolvedValue(labFile({ folderPageId: "home" }));
    vi.mocked(canManageFileSharing).mockResolvedValue(false);
  });

  it("needs sharing rights on the file to move it out to the top of the drive or into another folder", async () => {
    vi.mocked(loadAncestorChain).mockImplementation(async (id) => (id === "home" ? limited : [folder("other")]));
    expect(await moveFileTo(null)).toEqual(refused);
    expect(await moveFileTo("other")).toEqual(refused);
    expect(moveFile).not.toHaveBeenCalled();
  });

  it("needs sharing rights on the file to move it into a limited folder", async () => {
    m.projectFile.findUnique.mockResolvedValue(labFile());
    vi.mocked(loadAncestorChain).mockResolvedValue(limited);
    expect(await moveFileTo("home")).toEqual(refused);
  });

  it("does not ask for sharing rights inside the same limited folder", async () => {
    vi.mocked(loadAncestorChain).mockImplementation(async (id) =>
      id === "home" ? limited : [folder("inner", { parentPageId: "home" }), ...limited],
    );
    expect(await moveFileTo("inner")).toMatchObject({ ok: true });
    expect(canManageFileSharing).not.toHaveBeenCalled();
  });

  it("lets someone with sharing rights move it out, when they may also edit the drive it lands in", async () => {
    vi.mocked(canManageFileSharing).mockResolvedValue(true);
    vi.mocked(loadAncestorChain).mockImplementation(async (id) => (id === "home" ? limited : []));
    expect(await moveFileTo(null)).toMatchObject({ ok: true });
    vi.mocked(isLabMember).mockResolvedValue(false);
    expect(await moveFileTo(null)).toEqual({ ok: false, status: 403, error: "You can't move files into that destination" });
  });
});

describe("moveItem: file refusals", () => {
  it("answers 404 for a missing or trashed file", async () => {
    m.projectFile.findUnique.mockResolvedValue(labFile({ archivedAt: new Date() }));
    expect(await moveFileTo(null)).toEqual({ ok: false, status: 404, error: "File not found" });
  });

  it("answers 403 when the actor can't edit the file", async () => {
    vi.mocked(canEditFile).mockResolvedValue(false);
    expect(await moveFileTo(null)).toEqual({ ok: false, status: 403, error: "You can't move this file" });
    expect(moveFile).not.toHaveBeenCalled();
  });

  it("refuses a folder the actor can't edit", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("other")]);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as never);
    expect(await moveFileTo("other")).toEqual({
      ok: false,
      status: 403,
      error: "You can't place items in that folder",
    });
    expect(moveFile).not.toHaveBeenCalled();
  });

  it("refuses a destination folder that is missing or trashed", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("gone", { archivedAt: new Date() })]);
    expect(await moveFileTo("gone")).toMatchObject({ ok: false, status: 404 });
  });

  it("refuses a destination that is not a folder", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("doc", { kind: "FreeForm" })]);
    expect(await moveFileTo("doc")).toMatchObject({ ok: false, status: 400 });
  });

  it("refuses a drive the actor can't add to", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(await moveFileTo(null, { workspaceType: "Project", workspaceId: "projB" })).toEqual({
      ok: false,
      status: 403,
      error: "You can't move files into that destination",
    });
    expect(moveFile).not.toHaveBeenCalled();
  });

  it("refuses the top of the Projects group, which has no project", async () => {
    expect(await moveFileTo(null, { workspaceType: "Project", workspaceId: null })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(moveFile).not.toHaveBeenCalled();
  });

  it("refuses a move into My Drive from another drive", async () => {
    expect(await moveFileTo(null, { workspaceType: "Member", workspaceId: "u1" })).toEqual({
      ok: false,
      status: 400,
      error: "Nothing can be moved into My Drive",
    });
  });

  it("keeps Core files under Core", async () => {
    m.projectFile.findUnique.mockResolvedValue(labFile({ folderPageId: "coreSub" }));
    vi.mocked(loadAncestorChain).mockImplementation(async (id: string) =>
      id === "coreSub"
        ? [folder("coreSub", { parentPageId: "croot" }), folder("croot", { title: "Core", folderType: "Root" })]
        : [folder("general")],
    );
    expect(await moveFileTo("general")).toEqual({ ok: false, status: 400, error: "Core items stay in Core" });
    expect(moveFile).not.toHaveBeenCalled();
  });

  it("audits a move", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("other")]);
    await moveFileTo("other");
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "drive.item.move", targetId: "file" }),
    );
  });
});

describe("moveItem: agreements and rubrics", () => {
  const moveArtifact = (type: "agreement" | "rubric", folderId: string | null, drive?: Drive) =>
    moveItem({ item: { type, id: "a1" }, userId: "u1", target: { folderId, drive } });

  beforeEach(() => {
    m.signingDocument.findUnique.mockResolvedValue({ folderPageId: "old", archivedAt: null });
    m.rubric.findUnique.mockResolvedValue({ folderPageId: "old" });
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("dest", { workspaceType: "Core" })]);
  });

  it("files an agreement into a Core folder", async () => {
    expect(await moveArtifact("agreement", "dest")).toMatchObject({ ok: true, workspaceChanged: false });
    expect(m.signingDocument.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { folderPageId: "dest" } });
  });

  it("files a rubric into a Core folder", async () => {
    expect((await moveArtifact("rubric", "dest")).ok).toBe(true);
    expect(m.rubric.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { folderPageId: "dest" } });
  });

  it("asks for a folder", async () => {
    expect(await moveArtifact("agreement", null)).toEqual({
      ok: false,
      status: 400,
      error: "Pick a folder to move this into",
    });
  });

  it("refuses a folder outside the Core drive, the Lab included", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("dest", { workspaceType: "Project", workspaceId: "p" })]);
    expect(await moveArtifact("rubric", "dest")).toMatchObject({ ok: false, status: 400 });
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("dest", { workspaceType: "Lab" })]);
    expect(await moveArtifact("agreement", "dest")).toMatchObject({ ok: false, status: 400, error: "Agreements and rubrics only live in the Core drive" });
    expect(m.rubric.update).not.toHaveBeenCalled();
    expect(m.signingDocument.update).not.toHaveBeenCalled();
  });

  it("is for Core only", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(await moveArtifact("agreement", "dest")).toEqual({
      ok: false,
      status: 403,
      error: "You can't move this agreement",
    });
  });

  it("answers 404 for a trashed agreement", async () => {
    m.signingDocument.findUnique.mockResolvedValue({ folderPageId: null, archivedAt: new Date() });
    expect(await moveArtifact("agreement", "dest")).toMatchObject({ status: 404 });
  });

  it("refuses a folder the actor can't edit", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as never);
    expect(await moveArtifact("rubric", "dest")).toMatchObject({ ok: false, status: 403 });
    expect(m.rubric.update).not.toHaveBeenCalled();
  });
});
