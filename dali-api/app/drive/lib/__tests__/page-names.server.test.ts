import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { page: { findMany: vi.fn() }, projectFile: { findMany: vi.fn() } },
}));

import { prisma } from "~/lib/db.server";
import { suffixedTitle, uniqueTitle } from "../page-names.server";

const pageFind = prisma.page.findMany as unknown as ReturnType<typeof vi.fn>;
const fileFind = prisma.projectFile.findMany as unknown as ReturnType<typeof vi.fn>;

const lab = { workspaceType: "Lab" as const, workspaceId: null, parentPageId: null };
const titles = (...names: string[]) => names.map((title) => ({ title }));

beforeEach(() => {
  vi.resetAllMocks();
  pageFind.mockResolvedValue([]);
  fileFind.mockResolvedValue([]);
});

describe("suffixedTitle", () => {
  it("adds the number after a page title", () => {
    expect(suffixedTitle("Untitled", 2, "FreeForm")).toBe("Untitled 2");
    expect(suffixedTitle("New folder", 3, "Folder")).toBe("New folder 3");
  });

  it("puts the number before a file's extension", () => {
    expect(suffixedTitle("report.pdf", 2, "File")).toBe("report (2).pdf");
    expect(suffixedTitle("archive.tar.gz", 2, "File")).toBe("archive.tar (2).gz");
  });

  it("appends to a file with no extension, or a dotfile", () => {
    expect(suffixedTitle("README", 2, "File")).toBe("README (2)");
    expect(suffixedTitle(".env", 2, "File")).toBe(".env (2)");
  });
});

describe("uniqueTitle: pages", () => {
  it("keeps a free name, trimmed", async () => {
    expect(await uniqueTitle({ ...lab, kind: "FreeForm", title: "  Notes " })).toBe("Notes");
  });

  it("looks among live non-template pages of the same kind in the same place, ignoring case", async () => {
    await uniqueTitle({ ...lab, parentPageId: "f1", kind: "Folder", title: "Plans" });
    expect(pageFind).toHaveBeenCalledWith({
      where: {
        workspaceType: "Lab",
        workspaceId: null,
        parentPageId: "f1",
        parent: { kind: { not: "Notebook" } },
        kind: "Folder",
        archivedAt: null,
        isTemplate: false,
        title: { startsWith: "Plans", mode: "insensitive" },
      },
      select: { title: true },
    });
    expect(fileFind).not.toHaveBeenCalled();
  });

  it("checks the top level without a parent filter", async () => {
    await uniqueTitle({ ...lab, kind: "FreeForm", title: "Notes" });
    expect(pageFind.mock.calls[0][0].where).not.toHaveProperty("parent");
    expect(pageFind.mock.calls[0][0].where.parentPageId).toBeNull();
  });

  it("leaves the renamed or moved row out of the comparison", async () => {
    await uniqueTitle({ ...lab, kind: "FreeForm", title: "Notes", excludeId: "p9" });
    expect(pageFind.mock.calls[0][0].where.id).toEqual({ not: "p9" });
  });

  it("numbers a taken name", async () => {
    pageFind.mockResolvedValue(titles("Untitled"));
    expect(await uniqueTitle({ ...lab, kind: "FreeForm", title: "Untitled" })).toBe("Untitled 2");
  });

  it("matches a taken name regardless of case", async () => {
    pageFind.mockResolvedValue(titles("UNTITLED"));
    expect(await uniqueTitle({ ...lab, kind: "FreeForm", title: "untitled" })).toBe("untitled 2");
  });

  it("takes the first free number", async () => {
    pageFind.mockResolvedValue(titles("New folder", "New folder 2", "New folder 4"));
    expect(await uniqueTitle({ ...lab, kind: "Folder", title: "New folder" })).toBe("New folder 3");
  });

  it("is not blocked by a longer name that merely starts the same way", async () => {
    pageFind.mockResolvedValue(titles("Untitled whiteboard"));
    expect(await uniqueTitle({ ...lab, kind: "FreeForm", title: "Untitled" })).toBe("Untitled");
  });
});

describe("uniqueTitle: files", () => {
  it("looks among live files in the folder, scoped by project id for a project", async () => {
    await uniqueTitle({ workspaceType: "Project", workspaceId: "p1", parentPageId: "f1", kind: "File", title: "logo.png" });
    expect(fileFind).toHaveBeenCalledWith({
      where: {
        projectId: "p1",
        folderPageId: "f1",
        archivedAt: null,
        title: { startsWith: "logo", mode: "insensitive" },
      },
      select: { title: true },
    });
    expect(pageFind).not.toHaveBeenCalled();
  });

  it("scopes a lab or personal file by workspace columns", async () => {
    await uniqueTitle({ workspaceType: "Member", workspaceId: "u1", parentPageId: null, kind: "File", title: "a.txt" });
    expect(fileFind.mock.calls[0][0].where).toMatchObject({ workspaceType: "Member", workspaceId: "u1", folderPageId: null });
  });

  it("numbers a taken file name before its extension", async () => {
    fileFind.mockResolvedValue(titles("report.pdf", "report (2).pdf"));
    expect(await uniqueTitle({ ...lab, kind: "File", title: "report.pdf" })).toBe("report (3).pdf");
  });
});
