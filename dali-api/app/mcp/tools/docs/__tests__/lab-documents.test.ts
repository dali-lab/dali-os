import { describe, it, expect, beforeEach, vi } from "vitest";
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
import { prisma as __txDb } from "~/lib/db.server";
import { beforeEach as __txBefore } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isLabMember: vi.fn() };
});
vi.mock("~/lib/pages.server", () => ({
  createLabPage: vi.fn(),
  pageDepth: vi.fn(),
  collectSubtree: vi.fn(),
  MAX_PAGE_DEPTH: 6,
}));
vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
  getPageAccessBulk: vi.fn(),
  PAGE_ACCESS_SELECT: { id: true },
}));
vi.mock("~/drive/lib/page-trash.server", () => ({ trashPage: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore, isLabMember } from "~/lib/roles";
import { createLabPage, pageDepth, collectSubtree } from "~/lib/pages.server";
import { getPageAccess, getPageAccessBulk } from "~/lib/pageAccess.server";
import { trashPage } from "~/drive/lib/page-trash.server";
import {
  LIST_LAB_DOCUMENTS_TOOL,
  runListLabDocuments,
  runCreateLabDocument,
  LabDocumentError,
} from "~/mcp/tools/docs/lab-documents";

const mockPrisma = prisma as unknown as {
  page: {
    findMany: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(collectSubtree).mockResolvedValue({ ids: [], height: 0 });
  vi.mocked(trashPage).mockResolvedValue({ archivedDescendants: 0, archivedFiles: 0 });
  vi.mocked(getPageAccessBulk).mockImplementation(
    async (_u, pages) => new Map(pages.map((p) => [p.id, { canView: true, canEdit: false, canComment: false }])),
  );
});

describe("list_lab_documents", () => {
  it("requires the mcp:read scope", () => {
    expect(LIST_LAB_DOCUMENTS_TOOL.requiredScope).toBe("mcp:read");
  });

  it("rejects non-lab-members", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    await expect(runListLabDocuments("u1", {})).rejects.toMatchObject({
      name: "LabDocumentError",
      status: 403,
    });
  });

  it("returns documents for a lab member", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    mockPrisma.page.findMany.mockResolvedValue([
      { id: "p1", title: "Docs", kind: "FreeForm", parentPageId: null, pinnedAt: null, position: 0, updatedAt: new Date("2026-01-01"), iconEmoji: null, tags: [] },
    ]);

    const out = await runListLabDocuments("u1", {});
    expect(out.documents).toHaveLength(1);
    expect(out.documents[0]).toMatchObject({ id: "p1", title: "Docs", pinned: false });
  });

  it("lists only Lab-workspace pages, never Core ones, even for a Core caller", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true } as never);
    mockPrisma.page.findMany.mockResolvedValue([]);
    await runListLabDocuments("u1", {});
    await runListLabDocuments("u1", { parentPageId: "core-folder" });
    for (const call of mockPrisma.page.findMany.mock.calls) {
      expect(call[0].where).toMatchObject({ workspaceType: "Lab", workspaceId: null });
    }
  });

  const row = (id: string) => ({ id, title: id, kind: "FreeForm", parentPageId: null, pinnedAt: null, position: 0, updatedAt: new Date("2026-01-01"), iconEmoji: null, tags: [] });

  it("leaves out pages the caller can't view, and counts only what's left", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    mockPrisma.page.findMany.mockResolvedValue([row("open"), row("limited"), row("other")]);
    vi.mocked(getPageAccessBulk).mockResolvedValue(
      new Map([
        ["open", { canView: true, canEdit: false, canComment: false }],
        ["limited", { canView: false, canEdit: false, canComment: false }],
        ["other", { canView: true, canEdit: false, canComment: false }],
      ]),
    );

    const out = await runListLabDocuments("u1", {});
    expect(getPageAccessBulk).toHaveBeenCalledWith("u1", expect.any(Array));
    expect(out.documents.map((d) => d.id)).toEqual(["open", "other"]);
    expect(out.page).toMatchObject({ total: 2, hasMore: false });
  });

  it("refuses a parent folder the caller can't view without listing it", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: false } as never);

    await expect(runListLabDocuments("u1", { parentPageId: "hidden" })).rejects.toMatchObject({
      name: "LabDocumentError",
      status: 404,
    });
    expect(getPageAccess).toHaveBeenCalledWith("u1", "hidden");
    expect(mockPrisma.page.findMany).not.toHaveBeenCalled();
  });

  it("lists the children of a parent folder the caller can view", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true } as never);
    mockPrisma.page.findMany.mockResolvedValue([row("child")]);

    const out = await runListLabDocuments("u1", { parentPageId: "folder" });
    expect(mockPrisma.page.findMany.mock.calls[0][0].where).toMatchObject({ parentPageId: "folder" });
    expect(out.documents.map((d) => d.id)).toEqual(["child"]);
  });

  it("pages with an id tiebreak and a cursor, and the last page has none", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    mockPrisma.page.findMany.mockResolvedValue([row("a"), row("b"), row("c")]);

    const first = await runListLabDocuments("u1", { limit: 2 });
    expect(mockPrisma.page.findMany.mock.calls[0][0]).toMatchObject({
      orderBy: [{ pinnedAt: "desc" }, { position: "asc" }, { id: "asc" }],
    });
    expect(first.documents.map((d) => d.id)).toEqual(["a", "b"]);
    expect(first.page).toMatchObject({ hasMore: true, limit: 2, total: 3 });

    const second = await runListLabDocuments("u1", { limit: 2, cursor: first.page.nextCursor! });
    expect(second.documents.map((d) => d.id)).toEqual(["c"]);
    expect(second.page).toMatchObject({ nextCursor: null, hasMore: false });
  });
});

describe("creating a lab page", () => {
  it("rejects non-lab-members", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    await expect(
      runCreateLabDocument("u1", { title: "New doc" }),
    ).rejects.toMatchObject({ name: "LabDocumentError", status: 403 });
  });

  it("creates a lab document for a lab member", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    vi.mocked(createLabPage).mockResolvedValue({ id: "new-page" } as never);

    const out = await runCreateLabDocument("u1", { title: "New doc" });
    expect(out).toEqual({ id: "new-page" });
    expect(createLabPage).toHaveBeenCalledWith(expect.objectContaining({ title: "New doc", createdById: "u1" }));
  });

  describe("inside a folder", () => {
    const labFolder = { workspaceType: "Lab", workspaceId: null, kind: "Folder", archivedAt: null };

    beforeEach(() => {
      vi.mocked(isLabMember).mockResolvedValue(true);
      vi.mocked(createLabPage).mockResolvedValue({ id: "decks" } as never);
      mockPrisma.page.findUnique.mockResolvedValue(labFolder);
      vi.mocked(pageDepth).mockResolvedValue(1);
      vi.mocked(getPageAccess).mockResolvedValue({ canEdit: true } as never);
    });

    it("nests a folder inside a nested folder the caller can edit", async () => {
      const out = await runCreateLabDocument("u1", { title: "Decks", kind: "Folder", parentPageId: "core-partners" });
      expect(out).toEqual({ id: "decks" });
      expect(pageDepth).toHaveBeenCalledWith("core-partners");
      expect(getPageAccess).toHaveBeenCalledWith("u1", "core-partners");
      expect(createLabPage).toHaveBeenCalledWith({
        title: "Decks",
        createdById: "u1",
        kind: "Folder",
        parentPageId: "core-partners",
      });
    });

    it("nests a document two folders down", async () => {
      vi.mocked(pageDepth).mockResolvedValue(2);
      await runCreateLabDocument("u1", { title: "Notes", parentPageId: "deep" });
      expect(createLabPage).toHaveBeenCalledWith(expect.objectContaining({ parentPageId: "deep" }));
    });

    it.each([6, 7, -1])("refuses a folder at depth %i", async (depth) => {
      vi.mocked(pageDepth).mockResolvedValue(depth);
      await expect(
        runCreateLabDocument("u1", { title: "Too deep", kind: "Folder", parentPageId: "deep" }),
      ).rejects.toMatchObject({ status: 400, message: "Folder is too deeply nested" });
      expect(createLabPage).not.toHaveBeenCalled();
    });

    it("creates in the Core workspace when the parent folder is in Core, for someone who can edit it", async () => {
      mockPrisma.page.findUnique.mockResolvedValue({ ...labFolder, workspaceType: "Core" });
      await runCreateLabDocument("u1", { title: "Notes", parentPageId: "hiring" });
      expect(createLabPage).toHaveBeenCalledWith({
        title: "Notes",
        createdById: "u1",
        kind: "FreeForm",
        parentPageId: "hiring",
        workspace: "Core",
      });
    });

    it("refuses a Core folder to a caller who can't edit it", async () => {
      mockPrisma.page.findUnique.mockResolvedValue({ ...labFolder, workspaceType: "Core" });
      vi.mocked(getPageAccess).mockResolvedValue({ canEdit: false } as never);
      await expect(runCreateLabDocument("u1", { title: "Notes", parentPageId: "hiring" })).rejects.toMatchObject({ status: 403 });
      expect(createLabPage).not.toHaveBeenCalled();
    });

    it("refuses a folder the caller can't edit, such as a Core-only one", async () => {
      vi.mocked(getPageAccess).mockResolvedValue({ canEdit: false } as never);
      await expect(
        runCreateLabDocument("u1", { title: "Decks", kind: "Folder", parentPageId: "core-partners" }),
      ).rejects.toMatchObject({ status: 403, message: "You can't put things in that folder" });
      expect(createLabPage).not.toHaveBeenCalled();
    });

    it.each([
      ["missing", null, 404],
      ["archived", { ...labFolder, archivedAt: new Date() }, 404],
      ["in a project", { ...labFolder, workspaceType: "Project", workspaceId: "p1" }, 404],
      ["a document", { ...labFolder, kind: "FreeForm" }, 400],
    ])("refuses a parent that is %s", async (_label, parent, status) => {
      mockPrisma.page.findUnique.mockResolvedValue(parent);
      await expect(
        runCreateLabDocument("u1", { title: "Decks", kind: "Folder", parentPageId: "x" }),
      ).rejects.toMatchObject({ status });
      expect(createLabPage).not.toHaveBeenCalled();
    });
  });
});

__txBefore(() => {
  (__txDb as any).$transaction = vi.fn((arg: any) => (typeof arg === "function" ? arg(__txDb) : Promise.all(arg)));
});
