import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findMany: vi.fn() },
    projectFile: { findMany: vi.fn() },
    projectAssignment: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccessBulk: vi.fn(), PAGE_ACCESS_SELECT: { id: true } }));
vi.mock("~/lib/fileAccess.server", () => ({ filterViewableFiles: vi.fn() }));
vi.mock("~/drive/lib/drive.server", () => ({ DRIVE_PAGE_KINDS: ["Folder", "FreeForm", "Notebook", "Form"] }));
vi.mock("~/drive/lib/page-ancestry.server", () => ({ loadAncestorChains: vi.fn() }));
vi.mock("~/drive/lib/drive-roots.server", () => ({ findAllRoots: vi.fn(), ROOT_KEYS: ["core", "mentorship"] }));

import { prisma } from "~/lib/db.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { filterViewableFiles } from "~/lib/fileAccess.server";
import { loadAncestorChains } from "~/drive/lib/page-ancestry.server";
import { findAllRoots } from "~/drive/lib/drive-roots.server";
import { driveScopeIdsFor, searchDriveTitles } from "~/drive/lib/drive-search.server";

const db = prisma as unknown as Record<"page" | "projectFile" | "projectAssignment", { findMany: ReturnType<typeof vi.fn> }>;
const request = new Request("http://localhost/api/drive/search");

const pageRow = (id: string, over: Record<string, unknown> = {}) => ({ id, workspaceType: "Lab", workspaceId: null, parentPageId: null, ...over });
const search = (q = "handbook") => searchDriveTitles({ userId: "u1", q, termId: "t1", request, limit: 30 });

beforeEach(() => {
  vi.resetAllMocks();
  db.page.findMany.mockResolvedValue([]);
  db.projectFile.findMany.mockResolvedValue([]);
  db.projectAssignment.findMany.mockResolvedValue([]);
  vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) => new Map(pages.map((p: { id: string }) => [p.id, { canView: true }])) as never);
  vi.mocked(filterViewableFiles).mockImplementation(async (_u, files) => files);
  vi.mocked(loadAncestorChains).mockResolvedValue(new Map());
  vi.mocked(findAllRoots).mockResolvedValue({ byKey: { core: "coreRoot" }, ids: ["coreRoot"] });
});

describe("driveScopeIdsFor", () => {
  it("lists a Core-workspace page or file in Core without walking its folders", async () => {
    const out = await driveScopeIdsFor(
      "u1",
      [
        { id: "p", workspaceType: "Core", workspaceId: null, chainFrom: "p" },
        { id: "f", workspaceType: "Core", workspaceId: null, chainFrom: "hiring" },
      ],
      "t1",
    );
    expect(Object.fromEntries(out)).toEqual({ p: "core", f: "core" });
    expect(loadAncestorChains).not.toHaveBeenCalled();
    expect(findAllRoots).not.toHaveBeenCalled();
  });

  it("names the drive each item is listed in", async () => {
    db.projectAssignment.findMany.mockResolvedValue([{ projectId: "mine1" }]);
    vi.mocked(loadAncestorChains).mockResolvedValue(new Map([["in-core", [{ id: "in-core" }, { id: "coreRoot" }]]]) as never);
    const out = await driveScopeIdsFor(
      "u1",
      [
        { id: "a", workspaceType: "Member", workspaceId: "u1", chainFrom: "a" },
        { id: "b", workspaceType: "Project", workspaceId: "mine1", chainFrom: "b" },
        { id: "c", workspaceType: "Project", workspaceId: "other1", chainFrom: "c" },
        { id: "d", workspaceType: "EducationOffering", workspaceId: "o1", chainFrom: "d" },
        { id: "e", workspaceType: "Lab", workspaceId: null, chainFrom: "in-core" },
        { id: "f", workspaceType: "Lab", workspaceId: null, chainFrom: "plain" },
        { id: "g", workspaceType: null, workspaceId: null, projectId: "mine1", chainFrom: null },
      ],
      "t1",
    );
    expect(Object.fromEntries(out)).toEqual({ a: "mine", b: "projects", c: "projects-all", d: "education", e: "core", f: "lab", g: "projects" });
    expect(db.projectAssignment.findMany.mock.calls[0][0].where).toEqual({ userId: "u1", projectId: { in: ["mine1", "other1"] }, termId: "t1" });
  });

  it("asks for assignments in any term under All terms, and not at all with no projects", async () => {
    await driveScopeIdsFor("u1", [{ id: "b", workspaceType: "Project", workspaceId: "p", chainFrom: "b" }], null);
    expect(db.projectAssignment.findMany.mock.calls[0][0].where).toEqual({ userId: "u1", projectId: { in: ["p"] } });
    db.projectAssignment.findMany.mockClear();
    await driveScopeIdsFor("u1", [{ id: "a", workspaceType: "Member", workspaceId: "u1", chainFrom: "a" }], null);
    expect(db.projectAssignment.findMany).not.toHaveBeenCalled();
    expect(loadAncestorChains).not.toHaveBeenCalled();
  });
});

describe("searchDriveTitles", () => {
  it("finds pages and files by title in any drive, each with its drive", async () => {
    db.page.findMany.mockResolvedValue([pageRow("page-lab"), pageRow("page-proj", { workspaceType: "Project", workspaceId: "other1" })]);
    db.projectFile.findMany.mockResolvedValue([{ id: "file-edu", workspaceType: "EducationOffering", workspaceId: "o1", projectId: null, folderPageId: null }]);
    expect(await search()).toEqual([
      { id: "page-lab", scopeId: "lab" },
      { id: "page-proj", scopeId: "projects-all" },
      { id: "file-edu", scopeId: "education" },
    ]);
  });

  it("never returns a page or file the viewer cannot open", async () => {
    db.page.findMany.mockResolvedValue([pageRow("seen"), pageRow("hidden")]);
    vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) => new Map(pages.map((p: { id: string }) => [p.id, { canView: p.id === "seen" }])) as never);
    db.projectFile.findMany.mockResolvedValue([{ id: "f1", workspaceType: "Lab", workspaceId: null, projectId: null, folderPageId: null }]);
    vi.mocked(filterViewableFiles).mockResolvedValue([]);
    expect((await search()).map((h) => h.id)).toEqual(["seen"]);
  });

  it("lists an id once", async () => {
    db.page.findMany.mockResolvedValue([pageRow("dup"), pageRow("dup")]);
    expect((await search()).map((h) => h.id)).toEqual(["dup"]);
  });

  it("stops at the limit", async () => {
    db.page.findMany.mockResolvedValue(Array.from({ length: 50 }, (_, i) => pageRow(`p${i}`)));
    expect(await search()).toHaveLength(30);
  });

  it("matches case-insensitively, skips archived pages, notebook tabs and other people's personal pages", async () => {
    await search("Handbook");
    const where = db.page.findMany.mock.calls[0][0].where;
    expect(where.title).toEqual({ contains: "Handbook", mode: "insensitive" });
    expect(where.archivedAt).toBeNull();
    expect(where.NOT).toEqual({ parent: { kind: "Notebook" } });
    expect(where.OR).toEqual([{ workspaceType: { not: "Member" } }, { workspaceId: "u1" }]);
    expect(db.projectFile.findMany.mock.calls[0][0].where).toMatchObject({ archivedAt: null, title: { contains: "Handbook" } });
  });

  it("narrows to one owner when asked", async () => {
    await searchDriveTitles({ userId: "u1", q: "plan", termId: null, request, limit: 30, ownerId: "u2" });
    expect(db.page.findMany.mock.calls[0][0].where.createdById).toBe("u2");
    expect(db.projectFile.findMany.mock.calls[0][0].where.currentVersion).toEqual({ uploadedById: "u2" });
    await search();
    expect(db.page.findMany.mock.calls[1][0].where).not.toHaveProperty("createdById");
  });

  it("bounds what it reads", async () => {
    await search();
    expect(db.page.findMany.mock.calls[0][0].take).toBe(100);
    expect(db.projectFile.findMany.mock.calls[0][0].take).toBe(100);
  });
});
