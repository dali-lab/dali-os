import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    projectFile: { findUnique: vi.fn(), update: vi.fn() },
    form: { findUnique: vi.fn(), update: vi.fn() },
    signingDocument: { findUnique: vi.fn(), update: vi.fn() },
    rubric: { findUnique: vi.fn(), update: vi.fn() },
    page: { findUnique: vi.fn() },
  },
}));
vi.mock("~/forms/lib/form-page.server", () => ({ moveForm: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: unknown, res: unknown) => res,
  handlePreflight: () => null,
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/fileAccess.server", () => ({ canEditFile: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn(), PAGE_ACCESS_SELECT: { id: true } }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ moveFile: vi.fn() }));
vi.mock("~/drive/lib/page-ancestry.server", () => ({ loadAncestorChain: vi.fn() }));

import { moveForm } from "~/forms/lib/form-page.server";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { canEditFile } from "~/lib/fileAccess.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { logAuditEvent } from "~/lib/audit";
import { moveFile } from "~/drive/lib/file-lifecycle.server";
import { loadAncestorChain } from "~/drive/lib/page-ancestry.server";
import { action } from "~/routes/api.drive.move";

const m = prisma as any;

const call = async (body: unknown) => {
  const res: Response = await action({
    request: new Request("http://localhost/api/drive/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  } as never);
  return { status: res.status, json: await res.json() };
};

const FILE_MOVE = { itemType: "file", itemId: "f1", destFolderPageId: "folder" };
const FORM_MOVE = { itemType: "form", itemId: "fm1", destFolderPageId: "folder" };
const AGREEMENT_MOVE = { itemType: "agreement", itemId: "a1", destFolderPageId: "folder" };
const RUBRIC_MOVE = { itemType: "rubric", itemId: "r1", destFolderPageId: "folder" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(canEditFile).mockResolvedValue(true);
  vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true } as never);
  m.projectFile.findUnique.mockResolvedValue({ projectId: "proj", archivedAt: null });
  m.form.findUnique.mockResolvedValue({ id: "fm1" });
  m.signingDocument.findUnique.mockResolvedValue({ folderPageId: "src", archivedAt: null });
  m.rubric.findUnique.mockResolvedValue({ folderPageId: "src" });
  m.page.findUnique.mockResolvedValue({ id: "folder", kind: "Folder", archivedAt: null });
  vi.mocked(loadAncestorChain).mockResolvedValue([]);
});

describe("POST /api/drive/move root-bound items", () => {
  const root = (id: string, title: string) => ({ id, title, folderType: "Root" });

  it("refuses a file leaving a typed root", async () => {
    m.projectFile.findUnique.mockResolvedValue({ projectId: "proj", archivedAt: null, folderPageId: "src" });
    vi.mocked(loadAncestorChain).mockImplementation(async (id: string) =>
      (id === "src" ? [root("mroot", "Mentorship")] : []) as never,
    );
    const res = await call(FILE_MOVE);
    expect(res).toEqual({ status: 400, json: { error: "Mentorship items stay in Mentorship" } });
    expect(moveFile).not.toHaveBeenCalled();
  });

  it("allows a form to move within the same root", async () => {
    m.form.findUnique.mockResolvedValue({ id: "fm1", folderPageId: "src" });
    vi.mocked(loadAncestorChain).mockResolvedValue([root("core", "Core")] as never);
    const res = await call(FORM_MOVE);
    expect(res.status).toBe(200);
  });
});

describe("POST /api/drive/move", () => {
  it("files a project file into a folder the viewer can edit, then audits", async () => {
    const res = await call(FILE_MOVE);
    expect(res).toEqual({ status: 200, json: { ok: true } });
    expect(moveFile).toHaveBeenCalledWith(expect.objectContaining({ fileId: "f1", folderPageId: "folder", actorId: "u1" }));
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "drive.item.move", targetId: "f1" }),
    );
  });

  it("files a form", async () => {
    expect((await call(FORM_MOVE)).status).toBe(200);
    expect(moveForm).toHaveBeenCalledWith("fm1", "folder", expect.any(String), { request: expect.any(Request) });
  });

  it("unplaces an item without looking at any folder", async () => {
    expect((await call({ ...FILE_MOVE, destFolderPageId: null })).status).toBe(200);
    expect(m.page.findUnique).not.toHaveBeenCalled();
    expect(moveFile).toHaveBeenCalledWith(expect.objectContaining({ fileId: "f1", folderPageId: null, actorId: "u1" }));
  });

  describe("source refusals", () => {
    it("404s a missing or archived file", async () => {
      m.projectFile.findUnique.mockResolvedValue({ projectId: "proj", archivedAt: new Date() });
      expect(await call(FILE_MOVE)).toEqual({ status: 404, json: { error: "File not found" } });
      expect(moveFile).not.toHaveBeenCalled();
    });

    it("checks file edit access against the stored file and refuses without it", async () => {
      const file = { id: "f1", projectId: null, workspaceType: "Lab", workspaceId: null, folderPageId: "src", archivedAt: null };
      m.projectFile.findUnique.mockResolvedValue(file);
      vi.mocked(canEditFile).mockResolvedValue(false);
      expect(await call(FILE_MOVE)).toEqual({ status: 403, json: { error: "You can't move this file" } });
      expect(canEditFile).toHaveBeenCalledWith("u1", file, expect.any(Request));
      expect(moveFile).not.toHaveBeenCalled();
    });

    it("lets a non-Core member move a lab file they can edit", async () => {
      m.projectFile.findUnique.mockResolvedValue({ id: "f1", projectId: null, archivedAt: null });
      expect((await call(FILE_MOVE)).status).toBe(200);
      expect(isCore).not.toHaveBeenCalled();
    });

    it("404s a missing form", async () => {
      m.form.findUnique.mockResolvedValue(null);
      expect(await call(FORM_MOVE)).toEqual({ status: 404, json: { error: "Form not found" } });
    });

  });

  describe("destination refusals", () => {
    it("404s a missing folder", async () => {
      m.page.findUnique.mockResolvedValue(null);
      expect(await call(FILE_MOVE)).toEqual({ status: 404, json: { error: "Destination folder not found" } });
    });

    it("404s an archived folder and a page that isn't a folder", async () => {
      m.page.findUnique.mockResolvedValue({ id: "folder", kind: "Folder", archivedAt: new Date() });
      expect((await call(FILE_MOVE)).status).toBe(404);
      m.page.findUnique.mockResolvedValue({ id: "folder", kind: "FreeForm", archivedAt: null });
      expect((await call(FILE_MOVE)).status).toBe(404);
    });

    it("403s a folder the viewer can't edit, and writes nothing", async () => {
      vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as never);
      expect(await call(FILE_MOVE)).toEqual({ status: 403, json: { error: "You can't place items in that folder" } });
      expect(moveFile).not.toHaveBeenCalled();
      expect(logAuditEvent).not.toHaveBeenCalled();
    });
  });

  describe("precedence when both sides refuse", () => {
    it("reports the source first", async () => {
      vi.mocked(canEditFile).mockResolvedValue(false);
      m.page.findUnique.mockResolvedValue(null);
      expect(await call(FILE_MOVE)).toEqual({ status: 403, json: { error: "You can't move this file" } });
    });

    it("reports a missing source before a folder the viewer can't edit", async () => {
      m.projectFile.findUnique.mockResolvedValue(null);
      vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as never);
      expect((await call(FILE_MOVE)).status).toBe(404);
    });
  });
});

describe("POST /api/drive/move (forms)", () => {
  const formEdit = (canEdit: boolean) =>
    vi.mocked(getPageAccess).mockImplementation((async (_u: string, page: { id: string }) => ({
      canView: true,
      canEdit: page.id === "fm1" ? canEdit : true,
      canComment: true,
    })) as never);

  beforeEach(() => {
    m.page.findUnique.mockImplementation(async ({ where }: { where: { id: string; kind?: string } }) =>
      where.kind === "Form"
        ? { id: "fm1" }
        : { id: where.id, kind: "Folder", archivedAt: null },
    );
  });

  it("moves a form the viewer can edit", async () => {
    formEdit(true);
    expect((await call(FORM_MOVE)).status).toBe(200);
    expect(moveForm).toHaveBeenCalledWith("fm1", "folder", expect.any(String), { request: expect.any(Request) });
  });

  it("refuses a form the viewer cannot edit", async () => {
    formEdit(false);
    expect(await call(FORM_MOVE)).toEqual({ status: 403, json: { error: "You can't move this form" } });
    expect(moveForm).not.toHaveBeenCalled();
  });
});

describe("POST /api/drive/move (agreements and rubrics)", () => {
  beforeEach(() => vi.mocked(isCore).mockResolvedValue(true));

  it("lets Core move an agreement into a folder they can edit, then audits", async () => {
    expect(await call(AGREEMENT_MOVE)).toEqual({ status: 200, json: { ok: true } });
    expect(m.signingDocument.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { folderPageId: "folder" } });
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "drive.item.move", targetId: "a1", metadata: { itemType: "agreement", destFolderPageId: "folder" } }),
    );
  });

  it("lets Core move a rubric", async () => {
    expect((await call(RUBRIC_MOVE)).status).toBe(200);
    expect(m.rubric.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { folderPageId: "folder" } });
  });

  it("403s anyone but Core, and writes nothing", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(await call(AGREEMENT_MOVE)).toEqual({ status: 403, json: { error: "You can't move this agreement" } });
    expect(await call(RUBRIC_MOVE)).toEqual({ status: 403, json: { error: "You can't move this rubric" } });
    expect(m.signingDocument.update).not.toHaveBeenCalled();
    expect(m.rubric.update).not.toHaveBeenCalled();
  });

  it("404s a missing or archived agreement and a missing rubric", async () => {
    m.signingDocument.findUnique.mockResolvedValue({ folderPageId: "src", archivedAt: new Date() });
    expect(await call(AGREEMENT_MOVE)).toEqual({ status: 404, json: { error: "Agreement not found" } });
    m.signingDocument.findUnique.mockResolvedValue(null);
    expect((await call(AGREEMENT_MOVE)).status).toBe(404);
    m.rubric.findUnique.mockResolvedValue(null);
    expect(await call(RUBRIC_MOVE)).toEqual({ status: 404, json: { error: "Rubric not found" } });
  });

  it("refuses unplacing, which would hide the item from Drive, before reading anything", async () => {
    for (const body of [AGREEMENT_MOVE, RUBRIC_MOVE]) {
      expect(await call({ ...body, destFolderPageId: null })).toEqual({
        status: 400,
        json: { error: "Pick a folder to move this into" },
      });
    }
    expect(m.signingDocument.findUnique).not.toHaveBeenCalled();
    expect(m.rubric.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a folder Core can't edit", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as never);
    expect((await call(AGREEMENT_MOVE)).status).toBe(403);
    expect(m.signingDocument.update).not.toHaveBeenCalled();
  });

  it("keeps an agreement inside its root", async () => {
    vi.mocked(loadAncestorChain).mockImplementation(async (id: string) =>
      (id === "src" ? [{ id: "core", title: "Core", folderType: "Root" }] : []) as never,
    );
    expect((await call(AGREEMENT_MOVE)).status).toBe(400);
    expect(m.signingDocument.update).not.toHaveBeenCalled();
  });
});
