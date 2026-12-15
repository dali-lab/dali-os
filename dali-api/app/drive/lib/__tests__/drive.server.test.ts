import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/space-access.server", async () => (await import("~/lib/__tests__/space-access.mock")).openSpaceMock());
vi.mock("~/lib/db.server");
vi.mock("~/lib/pageAccess.server", () => {
  const getPageAccess = vi.fn();
  return {
    getPageAccess,
    PAGE_ACCESS_SELECT: { id: true },
    // Delegates to the getPageAccess mock per page so existing per-page mock
    // setups drive the batched path unchanged.
    getPageAccessBulk: vi.fn(async (userId: string, pages: Array<{ id: string }>) => {
      const m = new Map();
      for (const p of pages) m.set(p.id, await getPageAccess(userId, p));
      return m;
    }),
    layerRowsById: vi.fn((rows: Array<{ id: string }>) => new Map(rows.map((r) => [r.id, r]))),
    governingScopeMap: vi.fn((rows: Array<{ id: string }>) => new Map(rows.map((r) => [r.id, null]))),
  };
});
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn().mockResolvedValue(false),
  isProjectMember: vi.fn().mockResolvedValue(false),
  isLabMember: vi.fn().mockResolvedValue(true),
  getUserRoles: vi.fn().mockResolvedValue({ hasAlumniView: false }),
}));
vi.mock("~/lib/offering-manager.server", async (orig) => ({
  isOfferingInstructor: (await orig<typeof import("~/lib/offering-manager.server")>()).isOfferingInstructor,
  isOfferingManager: vi.fn().mockResolvedValue(false),
}));
vi.mock("~/drive/lib/page-audience.server", () => ({
  summarizeAudience: vi.fn(async (_viewer: string, rows: Array<{ id: string }>) =>
    new Map(rows.map((r) => [r.id, { kind: "private", label: `aud:${r.id}`, permission: "Edit" }])),
  ),
}));

import { prisma } from "~/lib/db.server";
import { getPageAccess, getPageAccessBulk, governingScopeMap } from "~/lib/pageAccess.server";
import { isCore, isProjectMember, getUserRoles } from "~/lib/roles";
import { isOfferingManager } from "~/lib/offering-manager.server";
import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import { summarizeAudience } from "~/drive/lib/page-audience.server";
import { loadDriveScope, buildLinkedProcessMap } from "~/drive/lib/drive.server";

const mockPrisma = prisma as unknown as {
  page: { findMany: ReturnType<typeof vi.fn>; groupBy: ReturnType<typeof vi.fn> };
  projectFile: { findMany: ReturnType<typeof vi.fn> };
  form: { findMany: ReturnType<typeof vi.fn> };
  applicationCycle: { findMany: ReturnType<typeof vi.fn> };
  cycleDomainForm: { findMany: ReturnType<typeof vi.fn> };
  educationOffering: { findMany: ReturnType<typeof vi.fn> };
};

const VIEW_ONLY = { canView: true, canEdit: false, canComment: false, canManageAccess: false, limited: false };
const DENIED = { canView: false, canEdit: false, canComment: false, canManageAccess: false, limited: false };

beforeEach(() => {
  vi.clearAllMocks();
  // Default: empty results
  mockPrisma.page.findMany.mockResolvedValue([]);
  mockPrisma.projectFile.findMany.mockResolvedValue([]);
  mockPrisma.form.findMany.mockResolvedValue([]);
  vi.mocked(getPageAccess).mockResolvedValue(VIEW_ONLY as any);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
});

describe("loadDriveScope — Lab scope", () => {
  it("returns lab-scoped files as DriveItems with type='file'", async () => {
    mockPrisma.projectFile.findMany.mockResolvedValue([
      {
        id: "f1",
        title: "Logo",
        folderPageId: null,
        updatedAt: new Date("2026-08-11T00:00:00Z"),
      },
    ]);

    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    const file = items.find((i) => i.id === "f1");
    expect(file).toBeDefined();
    expect(file?.type).toBe("file");
    expect(file?.href).toBe("/documents/file/f1");
  });

  it("queries projectFile with workspaceType=Lab, archivedAt=null (no-widening: never fetches project files)", async () => {
    await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(mockPrisma.projectFile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceType: "Lab", archivedAt: null }),
      }),
    );
    const callArg = mockPrisma.projectFile.findMany.mock.calls[0][0];
    expect(callArg.where).toMatchObject({ projectId: null });
  });

  it("never loads agreements or rubrics, even for Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(items.some((i) => i.type === "agreement" || i.type === "rubric")).toBe(false);
  });

  it("places the file at its folderPageId as parentFolderId", async () => {
    mockPrisma.projectFile.findMany.mockResolvedValue([
      {
        id: "f2",
        title: "Brand Kit",
        folderPageId: "folder-1",
        updatedAt: new Date("2026-08-11T00:00:00Z"),
      },
    ]);

    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    const file = items.find((i) => i.id === "f2");
    expect(file?.parentFolderId).toBe("folder-1");
  });

  it("filters out pages the viewer cannot see via getPageAccess", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      {
        id: "pg-secret",
        title: "Secret",
        kind: "FreeForm",
        parentPageId: null,
        iconEmoji: null,
        updatedAt: new Date(),
        workspaceType: "Lab",
        workspaceId: null,
        archivedAt: null,
        createdById: "other",
        partnerVisible: false,
        profileVisible: false,
        labListing: false,
        linkAccess: "Disabled",
        linkPermission: "View",
        scopeKind: null,
        scopeGroupId: null,
        scopePermission: null,
      },
    ]);
    vi.mocked(getPageAccess).mockResolvedValue(DENIED as any);

    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(items.find((i) => i.id === "pg-secret")).toBeUndefined();
  });
});

const pageRow = (over: Record<string, unknown>) => ({
  id: "pg",
  title: "Page",
  kind: "FreeForm",
  parentPageId: null,
  iconEmoji: null,
  updatedAt: new Date("2026-10-01T00:00:00Z"),
  workspaceType: "Lab",
  workspaceId: null,
  archivedAt: null,
  createdById: "other",
  partnerVisible: false,
  profileVisible: false,
  labListing: "None",
  linkAccess: "Restricted",
  linkPermission: "View",
  scopeKind: null,
  scopeGroupId: null,
  scopePermission: null,
  ...over,
});

describe("loadDriveScope — Core scope", () => {
  const agreementRows = [{ id: "ag1", name: "NDA", folderPageId: "fold", updatedAt: new Date(), gateScope: "None" }];
  const rubricRows = [{ id: "ru1", name: "Rubric", folderPageId: "fold", updatedAt: new Date() }];
  const db = prisma as unknown as {
    signingDocument: { findMany: ReturnType<typeof vi.fn> };
    rubric: { findMany: ReturnType<typeof vi.fn> };
  };

  beforeEach(() => {
    db.signingDocument.findMany.mockResolvedValue(agreementRows);
    db.rubric.findMany.mockResolvedValue(rubricRows);
  });

  afterEach(() => {
    db.signingDocument.findMany.mockResolvedValue([]);
    db.rubric.findMany.mockResolvedValue([]);
  });

  it("queries pages and files in the Core workspace only", async () => {
    await loadDriveScope({ userSub: "u1", scope: { kind: "Core" } });
    expect(mockPrisma.page.findMany.mock.calls[0][0].where).toMatchObject({ workspaceType: "Core", workspaceId: null });
    expect(mockPrisma.projectFile.findMany.mock.calls[0][0].where).toMatchObject({
      workspaceType: "Core",
      projectId: null,
      archivedAt: null,
    });
  });

  it("lists agreements and rubrics for Core viewers, with a can that lets them move but not delete", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Core" } });
    expect(items.find((i) => i.id === "ag1")).toMatchObject({ type: "agreement", can: { edit: true, organize: true, delete: false, share: false } });
    expect(items.find((i) => i.id === "ru1")?.type).toBe("rubric");
  });

  it("lists no agreements or rubrics for a viewer who is not Core", async () => {
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Core" } });
    expect(items.some((i) => i.type === "agreement" || i.type === "rubric")).toBe(false);
    expect(db.signingDocument.findMany).not.toHaveBeenCalled();
  });

  it("keeps a top-level Core file from a viewer who is not Core, and shows it to Core", async () => {
    mockPrisma.projectFile.findMany.mockResolvedValue([{ id: "loose", title: "Loose", folderPageId: null, updatedAt: new Date() }]);
    expect((await loadDriveScope({ userSub: "u1", scope: { kind: "Core" } })).some((i) => i.id === "loose")).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect((await loadDriveScope({ userSub: "u1", scope: { kind: "Core" } })).some((i) => i.id === "loose")).toBe(true);
  });

  it("gives each Core page a can from its own access result, read-only for alumni", async () => {
    const row = {
      id: "pg", title: "Page", kind: "FreeForm", parentPageId: null, iconEmoji: null, folderType: null, updatedAt: new Date(),
      workspaceType: "Core", workspaceId: null, archivedAt: null, createdById: "other", partnerVisible: false, profileVisible: false,
      labListing: null, linkAccess: "Restricted", linkPermission: "View", scopeKind: null, scopeGroupId: null, scopePermission: null,
    };
    mockPrisma.page.findMany.mockResolvedValue([row]);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true } as never);
    expect((await loadDriveScope({ userSub: "u1", scope: { kind: "Core" } })).find((i) => i.id === "pg")?.can?.edit).toBe(true);
    vi.mocked(getUserRoles).mockResolvedValueOnce({ hasAlumniView: true } as never);
    expect((await loadDriveScope({ userSub: "u1", scope: { kind: "Core" } })).find((i) => i.id === "pg")?.can?.edit).toBe(false);
  });
});

describe("loadDriveScope — notebooks", () => {
  it("asks for Notebook pages in every Lab, Project, Education and Member page query", async () => {
    mockPrisma.projectFile.findMany.mockResolvedValue([]);
    for (const scope of [
      { kind: "Lab" as const },
      { kind: "Project" as const, projectId: "proj-1" },
      { kind: "EducationOffering" as const, offeringId: "off-1" },
      { kind: "Member" as const },
    ]) {
      mockPrisma.page.findMany.mockClear();
      await loadDriveScope({ userSub: "u1", scope });
      const pageQueries = mockPrisma.page.findMany.mock.calls.map((c) => c[0].where.kind?.in);
      expect(pageQueries.filter(Boolean).length).toBeGreaterThan(0);
      for (const kinds of pageQueries.filter(Boolean)) expect(kinds).toContain("Notebook");
    }
  });

  it("lists a Lab notebook as a document that opens at /documents", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      pageRow({ id: "nb-1", title: "Weekly sync", kind: "Notebook", parentPageId: "folder-1" }),
    ]);

    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(items.find((i) => i.id === "nb-1")).toMatchObject({
      type: "doc",
      isWhiteboard: false,
      parentFolderId: "folder-1",
      href: "/documents/nb-1",
    });
  });

  it("still hides a notebook the viewer cannot see", async () => {
    mockPrisma.page.findMany.mockResolvedValue([pageRow({ id: "nb-2", kind: "Notebook" })]);
    vi.mocked(getPageAccess).mockResolvedValue(DENIED as any);

    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(items.find((i) => i.id === "nb-2")).toBeUndefined();
  });
});

describe("loadDriveScope — notebook tabs", () => {
  const scopes = [
    { kind: "Lab" as const },
    { kind: "Project" as const, projectId: "proj-1" },
    { kind: "EducationOffering" as const, offeringId: "off-1" },
    { kind: "Member" as const },
  ];

  it("leaves a notebook's tabs out of every page query", async () => {
    for (const scope of scopes) {
      mockPrisma.page.findMany.mockClear();
      await loadDriveScope({ userSub: "u1", scope });
      const queries = mockPrisma.page.findMany.mock.calls.map((c) => c[0].where).filter((w) => w.kind?.in);
      expect(queries.length).toBeGreaterThan(0);
      for (const where of queries) expect(where.NOT).toEqual({ parent: { kind: "Notebook" } });
    }
  });

  it("drops the tabs of a notebook from rows a caller already fetched", async () => {
    const rows = [
      pageRow({ id: "nb", kind: "Notebook" }),
      pageRow({ id: "tab", parentPageId: "nb" }),
      pageRow({ id: "plain", parentPageId: "folder" }),
    ];
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Project", projectId: "proj-1" }, preloadedProjectPages: rows as never });
    expect(items.map((i) => i.id).sort()).toEqual(["nb", "plain"]);
  });

  it("counts every notebook's tabs with one grouped query", async () => {
    mockPrisma.page.findMany.mockResolvedValue([pageRow({ id: "nb1", kind: "Notebook" }), pageRow({ id: "nb2", kind: "Notebook" }), pageRow({ id: "doc" })]);
    mockPrisma.page.groupBy.mockResolvedValue([{ parentPageId: "nb1", _count: { _all: 3 } }]);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(mockPrisma.page.groupBy).toHaveBeenCalledTimes(1);
    expect(mockPrisma.page.groupBy.mock.calls[0][0]).toMatchObject({
      by: ["parentPageId"],
      where: { parentPageId: { in: ["nb1", "nb2"] }, archivedAt: null },
    });
    expect(items.find((i) => i.id === "nb1")).toMatchObject({ tabCount: 3 });
    expect(items.find((i) => i.id === "nb2")).toMatchObject({ tabCount: 0 });
    expect(items.find((i) => i.id === "doc")).not.toHaveProperty("tabCount");
  });

  it("does not count when there is no notebook", async () => {
    mockPrisma.page.findMany.mockResolvedValue([pageRow({ id: "doc" })]);
    await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(mockPrisma.page.groupBy).not.toHaveBeenCalled();
  });
});

describe("loadDriveScope — page kinds", () => {
  const scopes = [
    ["Lab", { kind: "Lab" as const }],
    ["Project", { kind: "Project" as const, projectId: "proj-1" }],
    ["Education", { kind: "EducationOffering" as const, offeringId: "off-1" }],
    ["Member", { kind: "Member" as const }],
  ] as const;

  it.each(scopes)("%s: never asks for Shortcut pages", async (_n, scope) => {
    await loadDriveScope({ userSub: "u1", scope });

    const kindQueries = mockPrisma.page.findMany.mock.calls.filter((c) => c[0].where.kind?.in);
    expect(kindQueries.length).toBeGreaterThan(0);
    for (const call of kindQueries) expect(call[0].where.kind.in).not.toContain("Shortcut");
  });
});

describe("loadDriveScope — tags", () => {
  const tagRow = (id: string, label: string, color: string | null = "#ff0000") => ({ tag: { id, label, color } });
  const scopes = [
    { name: "Lab", scope: { kind: "Lab" as const } },
    { name: "Project", scope: { kind: "Project" as const, projectId: "proj-1" } },
    { name: "Education", scope: { kind: "EducationOffering" as const, offeringId: "off-1" } },
    { name: "Member", scope: { kind: "Member" as const } },
  ];

  it.each(scopes)("$name: selects only live tags as part of the page query, with no extra query", async ({ scope }) => {
    await loadDriveScope({ userSub: "u1", scope });
    const pageQueries = mockPrisma.page.findMany.mock.calls.map((c) => c[0]).filter((q) => q.where.kind?.in);
    expect(pageQueries.length).toBeGreaterThan(0);
    for (const q of pageQueries) {
      expect(q.select.tags).toEqual({
        where: { tag: { archivedAt: null } },
        select: { tag: { select: { id: true, label: true, color: true } } },
      });
    }
  });

  it.each(scopes)("$name: maps tags onto docs and folders, sorted by label", async ({ scope }) => {
    mockPrisma.page.findMany.mockResolvedValue([
      pageRow({ id: "folder-1", kind: "Folder", tags: [tagRow("t2", "Zeta", null), tagRow("t1", "Alpha")] }),
      pageRow({ id: "doc-1", tags: [tagRow("t3", "Mid", "#00f")] }),
      pageRow({ id: "doc-2" }),
    ]);
    const items = await loadDriveScope({ userSub: "u1", scope });
    expect(items.find((i) => i.id === "folder-1")).toMatchObject({
      tags: [
        { id: "t1", label: "Alpha", color: "#ff0000" },
        { id: "t2", label: "Zeta", color: null },
      ],
    });
    expect(items.find((i) => i.id === "doc-1")).toMatchObject({ tags: [{ id: "t3", label: "Mid", color: "#00f" }] });
    expect(items.find((i) => i.id === "doc-2")).toMatchObject({ tags: [] });
  });
});

describe("loadDriveScope — forms are Form-kind pages by page access", () => {
  const tag = { tag: { id: "t1", label: "Hiring", color: null } };
  const formRow = (over: Record<string, unknown> = {}) =>
    pageRow({ id: "form-1", title: "Application", kind: "Form", tags: [tag], partnerVisible: true, ...over });
  const scopes = [
    { name: "Lab", scope: { kind: "Lab" as const } },
    { name: "Project", scope: { kind: "Project" as const, projectId: "proj-1" } },
    { name: "Education", scope: { kind: "EducationOffering" as const, offeringId: "off-1" } },
  ];

  it.each(scopes)("$name: asks for Form pages in the page query", async ({ scope }) => {
    await loadDriveScope({ userSub: "u1", scope });
    const kinds = mockPrisma.page.findMany.mock.calls.map((c) => c[0].where.kind?.in).filter(Boolean);
    expect(kinds.length).toBeGreaterThan(0);
    for (const k of kinds) expect(k).toContain("Form");
  });

  it.each(scopes)("$name: maps a Form page to a form item with audience and tags", async ({ scope }) => {
    mockPrisma.page.findMany.mockResolvedValue([formRow()]);
    const items = await loadDriveScope({ userSub: "u1", scope });
    expect(items.find((i) => i.id === "form-1")).toEqual({
      can: expect.objectContaining({ edit: expect.any(Boolean) }),
      type: "form",
      id: "form-1",
      title: "Application",
      parentFolderId: null,
      iconEmoji: null,
      updatedAt: new Date("2026-10-01T00:00:00Z"),
      href: "/forms/edit/form-1",
      audience: { kind: "private", label: "aud:form-1", permission: "Edit" },
      tags: [{ id: "t1", label: "Hiring", color: null }],
      partnerVisible: true,
      linkedProcess: null,
    });
  });

  it.each(scopes)("$name: carries a form's emoji like a doc's", async ({ scope }) => {
    mockPrisma.page.findMany.mockResolvedValue([formRow({ iconEmoji: "📋" })]);
    const items = await loadDriveScope({ userSub: "u1", scope });
    expect(items.find((i) => i.id === "form-1")).toMatchObject({ type: "form", iconEmoji: "📋" });
  });

  it("keeps a form in a live folder under that folder", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      pageRow({ id: "folder-1", kind: "Folder" }),
      formRow({ parentPageId: "folder-1" }),
    ]);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(items.find((i) => i.id === "form-1")?.parentFolderId).toBe("folder-1");
  });

  it("attaches the process linkage keyed by form id", async () => {
    mockPrisma.page.findMany.mockResolvedValue([formRow()]);
    const linkedProcessMap = new Map([["form-1", { label: "Hiring 26F", href: "/hiring/c1" }]]);
    const items = await loadDriveScope({
      userSub: "u1",
      scope: { kind: "Lab" },
      linkedProcessMap,
    });
    expect(items.find((i) => i.id === "form-1")).toMatchObject({
      linkedProcess: { label: "Hiring 26F", href: "/hiring/c1" },
    });
  });
});

describe("loadDriveScope — form visibility", () => {
  const formRow = (over: Record<string, unknown> = {}) =>
    pageRow({ id: "form-1", title: "Application", kind: "Form", ...over });
  const lab = { kind: "Lab" as const };
  const only = (id: string, access: unknown) => (_u: string, p: any) =>
    Promise.resolve((p.id === id ? access : VIEW_ONLY) as any);

  it("shows a form the viewer can view", async () => {
    mockPrisma.page.findMany.mockResolvedValue([formRow()]);
    const items = await loadDriveScope({ userSub: "u1", scope: lab });
    expect(items.find((i) => i.id === "form-1")).toMatchObject({ type: "form", href: "/forms/edit/form-1" });
    expect(getPageAccess).toHaveBeenCalledWith("u1", expect.objectContaining({ id: "form-1" }));
  });

  it("hides a form the viewer cannot view", async () => {
    mockPrisma.page.findMany.mockResolvedValue([formRow(), pageRow({ id: "doc-1" })]);
    vi.mocked(getPageAccess).mockImplementation(only("form-1", DENIED));
    const items = await loadDriveScope({ userSub: "u1", scope: lab });
    expect(items.some((i) => i.id === "form-1")).toBe(false);
    expect(items.some((i) => i.id === "doc-1")).toBe(true);
  });

  it("hangs a form off its own parent folder", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      pageRow({ id: "folder-1", kind: "Folder" }),
      formRow({ parentPageId: "folder-1" }),
    ]);
    const items = await loadDriveScope({ userSub: "u1", scope: lab });
    expect(items.find((i) => i.id === "form-1")?.parentFolderId).toBe("folder-1");
  });

  it("keeps the form out of the doc rows and gives it the audience from the shared summary", async () => {
    mockPrisma.page.findMany.mockResolvedValue([formRow()]);
    const items = await loadDriveScope({ userSub: "u1", scope: lab });
    expect(items.filter((i) => i.id === "form-1")).toHaveLength(1);
    expect(items.find((i) => i.id === "form-1")).toMatchObject({ audience: { label: "aud:form-1" } });
  });

  it.each([
    { name: "Project", scope: { kind: "Project" as const, projectId: "proj-1" } },
    { name: "Education", scope: { kind: "EducationOffering" as const, offeringId: "off-1" } },
  ])("$name: lists a Form page", async ({ scope }) => {
    mockPrisma.page.findMany.mockResolvedValue([formRow()]);
    const items = await loadDriveScope({ userSub: "u1", scope });
    expect(items.find((i) => i.id === "form-1")).toMatchObject({ type: "form", parentFolderId: null });
  });

  it("Member: asks for Form pages and lists one the viewer owns", async () => {
    mockPrisma.page.findMany.mockResolvedValue([formRow({ parentPageId: "mine-folder" })]);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Member" } });
    const kinds = mockPrisma.page.findMany.mock.calls.map((c) => c[0].where.kind?.in).filter(Boolean);
    for (const k of kinds) expect(k).toContain("Form");
    expect(items.find((i) => i.id === "form-1")).toMatchObject({ type: "form", parentFolderId: "mine-folder" });
  });
});

describe("loadDriveScope — Project scope", () => {
  it("returns project-scoped files, not lab files", async () => {
    mockPrisma.projectFile.findMany.mockResolvedValue([
      { id: "pf1", title: "Report", folderPageId: null, updatedAt: new Date() },
    ]);

    const items = await loadDriveScope({
      userSub: "u1",
      scope: { kind: "Project", projectId: "proj-1" },
    });

    // Should query by projectId, NOT workspaceType
    const callArg = mockPrisma.projectFile.findMany.mock.calls[0][0];
    expect(callArg.where).toHaveProperty("projectId");
    expect(callArg.where).not.toHaveProperty("workspaceType");
    expect(items.some((i) => i.id === "pf1")).toBe(true);
  });
});

describe("loadDriveScope — audience", () => {
  const audienceOf = (items: Array<{ id: string }>, id: string) =>
    (items.find((i) => i.id === id) as { audience?: unknown } | undefined)?.audience;
  const folder = (over: Record<string, unknown> = {}) =>
    pageRow({ id: "folder-1", title: "Plans", kind: "Folder", ...over });
  const file = (over: Record<string, unknown> = {}) => ({
    id: "f1",
    title: "Brief",
    folderPageId: null,
    updatedAt: new Date("2026-10-01T00:00:00Z"),
    ...over,
  });
  const managers = () => {
    const [, , opts] = vi.mocked(summarizeAudience).mock.calls[0] as unknown as [
      string,
      unknown,
      { canManageSharing: (id: string) => boolean; governingByPageId: unknown },
    ];
    return opts;
  };

  it("summarises the pages the viewer can see in one call and attaches it to folders and docs", async () => {
    mockPrisma.page.findMany.mockResolvedValue([folder(), pageRow({ id: "doc-1", parentPageId: "folder-1" })]);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(summarizeAudience).toHaveBeenCalledTimes(1);
    expect(items.find((i) => i.id === "folder-1")).toMatchObject({ audience: { label: "aud:folder-1" } });
    expect(items.find((i) => i.id === "doc-1")).toMatchObject({ audience: { label: "aud:doc-1" } });
  });

  it("only summarises pages the viewer can see", async () => {
    mockPrisma.page.findMany.mockResolvedValue([pageRow({ id: "secret" }), pageRow({ id: "open" })]);
    vi.mocked(getPageAccess).mockImplementation(async (_u: string, p: any) =>
      (p.id === "secret" ? DENIED : VIEW_ONLY) as any,
    );
    await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    const rows = vi.mocked(summarizeAudience).mock.calls[0][1] as unknown as Array<{ id: string }>;
    expect(rows.map((r) => r.id)).toEqual(["open"]);
  });

  it("hands the loaded rows to access and the governing map to the summary (Lab)", async () => {
    mockPrisma.page.findMany.mockResolvedValue([folder()]);
    await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    const known = vi.mocked(getPageAccessBulk).mock.calls[0][4] as Map<string, unknown>;
    expect([...known.keys()]).toEqual([folder().id]);
    expect(managers().governingByPageId).toBe(vi.mocked(governingScopeMap).mock.results[0].value);
  });

  it("hands the loaded rows to access when a project folder is limited", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      pageRow({ id: "pf", workspaceType: "Project", workspaceId: "proj-1", scopeKind: "Private" }),
    ]);
    await loadDriveScope({ userSub: "u1", scope: { kind: "Project", projectId: "proj-1" } });
    const known = vi.mocked(getPageAccessBulk).mock.calls[0][4] as Map<string, unknown>;
    expect([...known.keys()]).toEqual(["pf"]);
    expect(managers().governingByPageId).toBe(vi.mocked(governingScopeMap).mock.results[0].value);
  });

  it("Lab: Core manages every page, a creator manages their own, others manage nothing", async () => {
    const rows = [pageRow({ id: "mine", createdById: "u1" }), pageRow({ id: "theirs", createdById: "x" })];
    mockPrisma.page.findMany.mockResolvedValue(rows);
    await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(managers().canManageSharing("mine")).toBe(true);
    expect(managers().canManageSharing("theirs")).toBe(false);

    vi.mocked(summarizeAudience).mockClear();
    vi.mocked(isCore).mockResolvedValue(true);
    await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(managers().canManageSharing("theirs")).toBe(true);
  });

  it("Project: Core or a project member manages; a lab-only viewer does not", async () => {
    mockPrisma.page.findMany.mockResolvedValue([pageRow({ id: "p", workspaceType: "Project", workspaceId: "proj-1" })]);
    const scope = { kind: "Project" as const, projectId: "proj-1" };
    await loadDriveScope({ userSub: "u1", scope });
    expect(managers().canManageSharing("p")).toBe(false);

    vi.mocked(summarizeAudience).mockClear();
    vi.mocked(isProjectMember).mockResolvedValue(true);
    await loadDriveScope({ userSub: "u1", scope });
    expect(managers().canManageSharing("p")).toBe(true);
    expect(isProjectMember).toHaveBeenCalledWith("u1", "proj-1", undefined);
  });

  it("Education: Core or an assigned instructor manages", async () => {
    mockPrisma.page.findMany.mockResolvedValue([pageRow({ id: "e", workspaceType: "EducationOffering", workspaceId: "off-1" })]);
    const assignment = (prisma as any).instructorAssignment.findFirst as ReturnType<typeof vi.fn>;
    const scope = { kind: "EducationOffering" as const, offeringId: "off-1" };
    assignment.mockResolvedValue(null);
    await loadDriveScope({ userSub: "u1", scope });
    expect(managers().canManageSharing("e")).toBe(false);

    vi.mocked(summarizeAudience).mockClear();
    assignment.mockResolvedValue({ id: "ia" });
    await loadDriveScope({ userSub: "u1", scope });
    expect(managers().canManageSharing("e")).toBe(true);
    expect(assignment).toHaveBeenCalledWith({ where: { userId: "u1", offeringId: "off-1" }, select: { id: true } });

    vi.mocked(summarizeAudience).mockClear();
    await runWithoutElevatedRoles(() => loadDriveScope({ userSub: "u1", scope }));
    expect(managers().canManageSharing("e")).toBe(false);
  });

  it("does not summarise anything for the viewer's own Member drive", async () => {
    mockPrisma.page.findMany.mockResolvedValue([pageRow({ id: "note", workspaceType: "Member" })]);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Member" } });
    expect(summarizeAudience).not.toHaveBeenCalled();
    expect(audienceOf(items, "note")).toBeUndefined();
  });

  describe("files", () => {
    it("a file takes its folder's audience, pointed at that folder, without the share list", async () => {
      mockPrisma.page.findMany.mockResolvedValue([folder({ title: "Plans" })]);
      vi.mocked(summarizeAudience).mockResolvedValueOnce(
        new Map([
          [
            "folder-1",
            {
              kind: "people",
              label: "Shared with 2 people and groups",
              count: 2,
              permission: "Edit",
              people: [{ id: "u2", name: "Ada", photoUrl: null }],
              canManage: true,
              inheritedFrom: { id: "elsewhere", title: "Elsewhere" },
            },
          ],
        ]),
      );
      mockPrisma.projectFile.findMany.mockResolvedValue([file({ folderPageId: "folder-1" })]);
      const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
      expect(audienceOf(items, "f1")).toEqual({
        kind: "people",
        label: "Shared with 2 people and groups",
        permission: "Edit",
        inheritedFrom: { id: "folder-1", title: "Plans" },
      });
    });

    it("a loose Lab file is open to the whole lab and editable", async () => {
      mockPrisma.projectFile.findMany.mockResolvedValue([file()]);
      const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
      expect(audienceOf(items, "f1")).toEqual({
        kind: "lab",
        label: "Everyone in the lab",
        permission: "Edit",
      });
    });

    it("a loose project file is lab-visible but not lab-editable", async () => {
      mockPrisma.projectFile.findMany.mockResolvedValue([file({ projectId: "proj-1" })]);
      const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Project", projectId: "proj-1" } });
      expect(audienceOf(items, "f1")).toMatchObject({ kind: "lab", permission: "View" });
    });

    it("a file whose folder is not in the listing gets no audience", async () => {
      mockPrisma.projectFile.findMany.mockResolvedValue([file({ folderPageId: "unlisted" })]);
      const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
      expect(audienceOf(items, "f1")).toBeUndefined();
    });

    it("Member files carry no audience", async () => {
      mockPrisma.projectFile.findMany.mockResolvedValue([file()]);
      const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Member" } });
      expect(audienceOf(items, "f1")).toBeUndefined();
    });
  });
});

const later = <T>(value: T, ms: number) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

describe("file folder checks", () => {
  const fileRow = (id: string, folderPageId: string | null, over: Record<string, unknown> = {}) => ({
    id,
    title: id,
    folderPageId,
    projectId: "proj-1",
    updatedAt: new Date("2026-10-01T00:00:00Z"),
    ...over,
  });
  const rows = [fileRow("f1", "slow"), fileRow("f2", "hidden"), fileRow("f3", null), fileRow("f4", "slow")];

  function accessByFolder() {
    let inFlight = 0;
    let peak = 0;
    vi.mocked(getPageAccess).mockImplementation((async (_user: string, folderId: string) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      const access = await later(folderId === "hidden" ? DENIED : VIEW_ONLY, folderId === "slow" ? 20 : 1);
      inFlight--;
      return access;
    }) as never);
    return () => peak;
  }

  it.each([
    ["Lab", { kind: "Lab" as const }],
    ["Project", { kind: "Project" as const, projectId: "proj-1" }],
  ])("%s: checks each distinct folder once, all at the same time, and keeps the files' order", async (_n, scope) => {
    mockPrisma.projectFile.findMany.mockResolvedValue(rows);
    const peak = accessByFolder();

    const items = await loadDriveScope({ userSub: "u1", scope });

    expect(items.filter((i) => i.type === "file").map((i) => i.id)).toEqual(["f1", "f3", "f4"]);
    const folders = vi.mocked(getPageAccess).mock.calls.map((c) => c[1]);
    expect(folders.sort()).toEqual(["hidden", "slow"]);
    expect(peak()).toBe(2);
  });
});

describe("buildLinkedProcessMap", () => {
  const cycle = (id: string, name: string, extra: Record<string, unknown>) => ({ id, name, ...extra });

  afterEach(() => {
    mockPrisma.applicationCycle.findMany.mockReset().mockResolvedValue([]);
    mockPrisma.cycleDomainForm.findMany.mockReset().mockResolvedValue([]);
    mockPrisma.educationOffering.findMany.mockReset().mockResolvedValue([]);
  });

  it("lets the first binding win in a fixed order, whichever query answers first", async () => {
    mockPrisma.applicationCycle.findMany.mockImplementation(async (args: any) =>
      args.where.applicationFormId
        ? later([cycle("c1", "26F", { applicationFormId: "shared" })], 20)
        : [cycle("c2", "27W", { continuedInterestFormId: "shared" })],
    );
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { formId: "shared", applicationCycle: { id: "c3", name: "27S" } },
      { formId: "challenge", applicationCycle: { id: "c3", name: "27S" } },
    ]);
    mockPrisma.educationOffering.findMany.mockResolvedValue([
      { id: "o1", title: "Intro", applicationFormId: "challenge" },
      { id: "o2", title: "Studio", applicationFormId: "edu" },
    ]);

    const map = await buildLinkedProcessMap();

    expect(map.get("shared")).toEqual({ label: "Hiring – 26F", href: "/hiring/lead/cycle/c1" });
    expect(map.get("challenge")).toEqual({ label: "Hiring – 27S", href: "/hiring/lead/cycle/c3" });
    expect(map.get("edu")).toEqual({ label: "Studio", href: "/education/manage/o2" });
  });

  it("prefers the continued-interest form over a challenge form bound to the same id", async () => {
    mockPrisma.applicationCycle.findMany.mockImplementation(async (args: any) =>
      args.where.continuedInterestFormId ? [cycle("c2", "27W", { continuedInterestFormId: "dup" })] : [],
    );
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { formId: "dup", applicationCycle: { id: "c3", name: "27S" } },
    ]);

    const map = await buildLinkedProcessMap();

    expect(map.get("dup")).toEqual({ label: "Hiring – 27W", href: "/hiring/lead/cycle/c2" });
  });

  it("starts all four lookups before any of them answers", async () => {
    const started: string[] = [];
    const slow = (name: string) => async () => {
      started.push(name);
      return later([], 5);
    };
    mockPrisma.applicationCycle.findMany.mockImplementation(slow("cycle"));
    mockPrisma.cycleDomainForm.findMany.mockImplementation(slow("domain"));
    mockPrisma.educationOffering.findMany.mockImplementation(slow("offering"));

    const pending = buildLinkedProcessMap();
    expect(started.sort()).toEqual(["cycle", "cycle", "domain", "offering"]);
    await pending;
  });
});

describe("loadDriveScope: per-item capabilities", () => {
  const row = (over: Record<string, unknown>) => ({
    id: "pg",
    title: "Page",
    kind: "FreeForm",
    parentPageId: null,
    iconEmoji: null,
    folderType: null,
    updatedAt: new Date(),
    workspaceType: "Lab",
    workspaceId: null,
    archivedAt: null,
    createdById: "other",
    partnerVisible: false,
    profileVisible: false,
    labListing: null,
    linkAccess: "Restricted",
    linkPermission: "View",
    scopeKind: null,
    scopeGroupId: null,
    scopePermission: null,
    ...over,
  });
  const EDIT = { canView: true, canEdit: true, canComment: true };

  it("gives each Lab page a can from its own access result", async () => {
    mockPrisma.page.findMany.mockResolvedValue([row({ id: "a" }), row({ id: "b" })]);
    vi.mocked(getPageAccess).mockImplementation((async (_u: string, p: { id: string }) => (p.id === "a" ? EDIT : VIEW_ONLY)) as never);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(items.find((i) => i.id === "a")?.can).toEqual({ edit: true, organize: true, delete: true, share: false });
    expect(items.find((i) => i.id === "b")?.can).toEqual({ edit: false, organize: false, delete: false, share: false });
  });

  it("makes Lab pages read-only for alumni unless a share names them", async () => {
    vi.mocked(getUserRoles).mockResolvedValueOnce({ hasAlumniView: true } as never);
    mockPrisma.page.findMany.mockResolvedValue([row({ id: "a" })]);
    vi.mocked(getPageAccess).mockResolvedValue(EDIT as never);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(items.find((i) => i.id === "a")?.can?.edit).toBe(false);
  });

  it("gives a file its folder's capabilities and a loose file the viewer's drive-level rule", async () => {
    mockPrisma.page.findMany.mockResolvedValue([row({ id: "fold", kind: "Folder" })]);
    vi.mocked(getPageAccess).mockResolvedValue(VIEW_ONLY as never);
    mockPrisma.projectFile.findMany.mockResolvedValue([
      { id: "in", title: "In", folderPageId: "fold", updatedAt: new Date() },
      { id: "loose", title: "Loose", folderPageId: null, updatedAt: new Date() },
    ]);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
    expect(items.find((i) => i.id === "in")?.can?.edit).toBe(false);
    expect(items.find((i) => i.id === "loose")?.can?.edit).toBe(true);
  });

  it("lets project members edit and other lab members only view", async () => {
    mockPrisma.page.findMany.mockResolvedValue([row({ id: "p", workspaceType: "Project", workspaceId: "proj" })]);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect((await loadDriveScope({ userSub: "u1", scope: { kind: "Project", projectId: "proj" } }))[0].can?.edit).toBe(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    expect((await loadDriveScope({ userSub: "u1", scope: { kind: "Project", projectId: "proj" } }))[0].can?.edit).toBe(false);
  });

  it("gives a non-member their own access per page, so a direct Edit share counts, in one batched call", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      row({ id: "shared", workspaceType: "Project", workspaceId: "proj" }),
      row({ id: "other", workspaceType: "Project", workspaceId: "proj" }),
    ]);
    vi.mocked(getPageAccess).mockImplementation((async (_u: string, p: { id: string }) => (p.id === "shared" ? EDIT : VIEW_ONLY)) as never);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Project", projectId: "proj" } });
    expect(items.find((i) => i.id === "shared")?.can).toMatchObject({ edit: true, organize: true, delete: true });
    expect(items.find((i) => i.id === "other")?.can?.edit).toBe(false);
    expect(getPageAccessBulk).toHaveBeenCalledTimes(1);
  });

  it("gives an offering page a direct share's edit to a viewer who is not a manager", async () => {
    mockPrisma.page.findMany.mockResolvedValue([row({ id: "e", workspaceType: "EducationOffering", workspaceId: "off" })]);
    vi.mocked(getPageAccess).mockResolvedValue(EDIT as never);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "EducationOffering", offeringId: "off" } });
    expect(items[0].can?.edit).toBe(true);
  });

  it("does no extra access work for project members, and keeps project queries flat as pages grow", async () => {
    const run = async (n: number, member: boolean) => {
      vi.mocked(isProjectMember).mockResolvedValue(member);
      mockPrisma.page.findMany.mockClear();
      vi.mocked(getPageAccessBulk).mockClear();
      mockPrisma.page.findMany.mockResolvedValue(Array.from({ length: n }, (_, i) => row({ id: `p${i}`, workspaceType: "Project", workspaceId: "proj" })));
      await loadDriveScope({ userSub: "u1", scope: { kind: "Project", projectId: "proj" } });
      return { queries: mockPrisma.page.findMany.mock.calls.length, bulk: vi.mocked(getPageAccessBulk).mock.calls.length };
    };
    const members = await run(40, true);
    expect(members.bulk).toBe(0);
    expect(members).toEqual(await run(2, true));
    expect(await run(40, false)).toEqual(await run(2, false));
  });

  it("lets offering managers edit and nobody else", async () => {
    mockPrisma.page.findMany.mockResolvedValue([row({ id: "e", workspaceType: "EducationOffering", workspaceId: "off" })]);
    vi.mocked(isOfferingManager).mockResolvedValueOnce(true);
    expect((await loadDriveScope({ userSub: "u1", scope: { kind: "EducationOffering", offeringId: "off" } }))[0].can?.edit).toBe(true);
  });

  it("keeps the page query count flat as pages grow", async () => {
    const run = async (n: number) => {
      mockPrisma.page.findMany.mockClear();
      mockPrisma.page.findMany.mockResolvedValue(Array.from({ length: n }, (_, i) => row({ id: `p${i}` })));
      await loadDriveScope({ userSub: "u1", scope: { kind: "Lab" } });
      return mockPrisma.page.findMany.mock.calls.length + vi.mocked(getPageAccessBulk).mock.calls.length;
    };
    const few = await run(2);
    vi.mocked(getPageAccessBulk).mockClear();
    const many = await run(40);
    expect(many).toBe(few);
  });

  it("gives My Drive items full capabilities", async () => {
    mockPrisma.page.findMany.mockResolvedValue([row({ id: "m", workspaceType: "Member" })]);
    const items = await loadDriveScope({ userSub: "u1", scope: { kind: "Member" } });
    expect(items[0].can).toEqual({ edit: true, organize: true, delete: true, share: true });
  });
});
