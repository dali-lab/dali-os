import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/project-access.server", () => ({ canEditProject: vi.fn() }));
vi.mock("~/lib/fileAccess.server", () => ({ filterViewableFiles: vi.fn() }));
vi.mock("~/lib/pageAccess.server", async (orig) => {
  const real = await orig<typeof import("~/lib/pageAccess.server")>();
  return {
    PAGE_ACCESS_SELECT: real.PAGE_ACCESS_SELECT,
    layerRowsById: real.layerRowsById,
    getPageAccess: vi.fn(),
    getPageAccessBulk: vi.fn(),
  };
});

import { prisma } from "~/lib/db.server";
import { canEditProject } from "~/lib/project-access.server";
import { filterViewableFiles } from "~/lib/fileAccess.server";
import { getPageAccess, getPageAccessBulk } from "~/lib/pageAccess.server";
import { runListProjectPages, LIST_PROJECT_PAGES_TOOL } from "~/mcp/tools/list-project-pages";
import { runListProjectFiles, LIST_PROJECT_FILES_TOOL } from "~/mcp/tools/list-project-files";

const mockPrisma = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  page: { findMany: ReturnType<typeof vi.fn> };
  projectFile: { findMany: ReturnType<typeof vi.fn> };
};

let hidden = new Set<string>();

beforeEach(() => {
  vi.clearAllMocks();
  hidden = new Set();
  vi.mocked(canEditProject).mockResolvedValue(true);
  vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) =>
    new Map(pages.map((p) => [p.id, { canView: !hidden.has(p.id), canEdit: false, canComment: false }])),
  );
  vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canEdit: false, canComment: false });
  vi.mocked(filterViewableFiles).mockImplementation(async (_u, files) => files.filter((f) => !hidden.has(f.id)));
});

const pageRow = (id: string, parentPageId: string | null, position = 0) => ({
  id,
  parentPageId,
  workspaceType: "Project",
  workspaceId: "p1",
  title: id,
  kind: "FreeForm",
  iconEmoji: null,
  position,
  archivedAt: null,
});

describe("list_project_pages", () => {
  it("describes the access filter", () => {
    expect(LIST_PROJECT_PAGES_TOOL.description).toContain("pages you can open");
  });

  it("renders every level up to MAX_PAGE_DEPTH", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", overviewPageId: null, prdPageId: null });
    mockPrisma.page.findMany.mockResolvedValue(
      Array.from({ length: 8 }, (_, i) => pageRow(`d${i}`, i === 0 ? null : `d${i - 1}`)),
    );
    const out = await runListProjectPages("u1", { projectId: "p1" });
    let node = out.pages[0];
    const seen = [node.id];
    while (node.children.length > 0) {
      node = node.children[0];
      seen.push(node.id);
    }
    expect(seen).toEqual(["d0", "d1", "d2", "d3", "d4", "d5", "d6"]);
  });

  it("pages top-level pages with their subtrees intact", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", overviewPageId: null, prdPageId: null });
    mockPrisma.page.findMany.mockResolvedValue([
      pageRow("r1", null, 0),
      pageRow("r2", null, 1),
      pageRow("r3", null, 2),
      pageRow("r1-c", "r1"),
    ]);
    const first = await runListProjectPages("u1", { projectId: "p1", limit: 2 });
    expect(first.pages.map((p) => p.id)).toEqual(["r1", "r2"]);
    expect(first.pages[0].children.map((c) => c.id)).toEqual(["r1-c"]);
    expect(first.page).toMatchObject({ hasMore: true, total: 3 });
    const second = await runListProjectPages("u1", { projectId: "p1", limit: 2, cursor: first.page.nextCursor! });
    expect(second.pages.map((p) => p.id)).toEqual(["r3"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("omits restricted pages before paging and lifts their visible children to the top level", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", overviewPageId: null, prdPageId: null });
    mockPrisma.page.findMany.mockResolvedValue([
      pageRow("open", null, 0),
      pageRow("limited", null, 1),
      pageRow("limited-hidden", "limited"),
      pageRow("limited-shared", "limited"),
    ]);
    hidden = new Set(["limited", "limited-hidden"]);
    const out = await runListProjectPages("u2", { projectId: "p1" });
    expect(out.pages.map((p) => p.id).sort()).toEqual(["limited-shared", "open"]);
    expect(out.page.total).toBe(2);
    expect(JSON.stringify(out)).not.toContain("limited-hidden");
    const [, rows, , options, known] = vi.mocked(getPageAccessBulk).mock.calls[0];
    expect(rows).toHaveLength(4);
    expect(options).toEqual({ includeArchived: false });
    expect(known?.size).toBe(4);
  });

  it("masks overview and PRD ids the caller cannot open", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", overviewPageId: "ov", prdPageId: "prd" });
    mockPrisma.page.findMany.mockResolvedValue([pageRow("ov", null, 0), pageRow("prd", null, 1)]);
    hidden = new Set(["prd"]);
    const out = await runListProjectPages("u2", { projectId: "p1" });
    expect(out.overviewPageId).toBe("ov");
    expect(out.prdPageId).toBeNull();
    expect(getPageAccess).not.toHaveBeenCalled();
  });

  it("checks an overview page outside the listed rows on its own", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", overviewPageId: "elsewhere", prdPageId: null });
    mockPrisma.page.findMany.mockResolvedValue([]);
    const denied = await runListProjectPages("u2", { projectId: "p1" });
    expect(denied.overviewPageId).toBeNull();
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: false });
    const allowed = await runListProjectPages("u2", { projectId: "p1" });
    expect(allowed.overviewPageId).toBe("elsewhere");
    expect(getPageAccess).toHaveBeenCalledWith("u2", "elsewhere");
  });

  it("refuses includeArchived without edit access to the project", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", overviewPageId: null, prdPageId: null });
    vi.mocked(canEditProject).mockResolvedValue(false);
    await expect(runListProjectPages("u2", { projectId: "p1", includeArchived: true })).rejects.toMatchObject({
      status: 403,
    });
    expect(mockPrisma.page.findMany).not.toHaveBeenCalled();
  });

  it("resolves archived pages for a project editor who asks for them", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", overviewPageId: null, prdPageId: null });
    mockPrisma.page.findMany.mockResolvedValue([{ ...pageRow("old", null), archivedAt: new Date("2026-01-01T00:00:00Z") }]);
    const out = await runListProjectPages("u1", { projectId: "p1", includeArchived: true });
    expect(out.pages.map((p) => p.id)).toEqual(["old"]);
    expect(mockPrisma.page.findMany.mock.calls[0][0].where).not.toHaveProperty("archivedAt");
    expect(vi.mocked(getPageAccessBulk).mock.calls[0][3]).toEqual({ includeArchived: true });
  });

  it("404s a missing project", async () => {
    mockPrisma.project.findUnique.mockResolvedValue(null);
    await expect(runListProjectPages("u1", { projectId: "nope" })).rejects.toMatchObject({ status: 404 });
  });
});

const fileRow = (id: string) => ({
  id,
  title: id,
  archivedAt: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-02T00:00:00Z"),
  projectId: "p1",
  workspaceType: "Project",
  workspaceId: "p1",
  folderPageId: null,
  linkAccess: "Inherit",
  linkPermission: "View",
  currentVersion: null,
});

describe("list_project_files", () => {
  it("describes the access filter", () => {
    expect(LIST_PROJECT_FILES_TOOL.description).toContain("files you can open");
  });

  it("returns current-version metadata", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.projectFile.findMany.mockResolvedValue([
      {
        ...fileRow("f1"),
        title: "Spec",
        currentVersion: {
          id: "v1",
          fileName: "spec.pdf",
          contentType: "application/pdf",
          sizeBytes: 1024,
          createdAt: new Date("2026-06-05T00:00:00Z"),
        },
      },
    ]);
    const out = await runListProjectFiles("u1", { projectId: "p1" });
    expect(out.files[0]).toMatchObject({ id: "f1", title: "Spec", currentVersion: { fileName: "spec.pdf" } });
    expect(Object.keys(out.files[0])).not.toContain("folderPageId");
  });

  it("omits files the caller cannot open before counting and paging", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.projectFile.findMany.mockResolvedValue([
      fileRow("f1"),
      { ...fileRow("limited"), folderPageId: "limited-folder" },
      fileRow("f2"),
      fileRow("f3"),
    ]);
    hidden = new Set(["limited"]);
    const first = await runListProjectFiles("u2", { projectId: "p1", limit: 2 });
    expect(first.files.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(first.page).toMatchObject({ hasMore: true, total: 3 });
    expect(mockPrisma.projectFile.findMany.mock.calls[0][0].orderBy).toEqual([{ updatedAt: "desc" }, { id: "asc" }]);
    const second = await runListProjectFiles("u2", { projectId: "p1", limit: 2, cursor: first.page.nextCursor! });
    expect(second.files.map((f) => f.id)).toEqual(["f3"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
    expect(vi.mocked(filterViewableFiles).mock.calls[0][0]).toBe("u2");
  });

  it("refuses includeArchived without edit access to the project", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    vi.mocked(canEditProject).mockResolvedValue(false);
    await expect(runListProjectFiles("u2", { projectId: "p1", includeArchived: true })).rejects.toMatchObject({
      status: 403,
    });
    expect(mockPrisma.projectFile.findMany).not.toHaveBeenCalled();
  });

  it("includes archived files for a project editor", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.projectFile.findMany.mockResolvedValue([]);
    await runListProjectFiles("u1", { projectId: "p1", includeArchived: true });
    expect(canEditProject).toHaveBeenCalledWith("u1", "p1");
    expect(mockPrisma.projectFile.findMany.mock.calls[0][0].where).toEqual({ projectId: "p1" });
  });

  it("excludes archived files by default without an edit check", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.projectFile.findMany.mockResolvedValue([]);
    await runListProjectFiles("u2", { projectId: "p1" });
    expect(canEditProject).not.toHaveBeenCalled();
    expect(mockPrisma.projectFile.findMany.mock.calls[0][0].where).toEqual({ projectId: "p1", archivedAt: null });
  });

  it("rejects a bad cursor", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.projectFile.findMany.mockResolvedValue([]);
    await expect(runListProjectFiles("u1", { projectId: "p1", cursor: "nope" })).rejects.toThrow(/Invalid cursor/);
  });

  it("404s a missing project", async () => {
    mockPrisma.project.findUnique.mockResolvedValue(null);
    await expect(runListProjectFiles("u1", { projectId: "nope" })).rejects.toMatchObject({ status: 404 });
  });
});
