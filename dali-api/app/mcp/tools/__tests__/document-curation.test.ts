import { describe, it, expect, beforeEach, vi } from "vitest";
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
import { prisma as __txDb } from "~/lib/db.server";
import { beforeEach as __txBefore } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isProjectMember: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/pages.server", () => ({ collectSubtree: vi.fn() }));
vi.mock("~/drive/lib/page-trash.server", () => ({ trashPage: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ trashFile: vi.fn(), updateFile: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { logAuditEvent } from "~/lib/audit";
import { trashPage } from "~/drive/lib/page-trash.server";
import { trashFile, updateFile } from "~/drive/lib/file-lifecycle.server";
import { emit } from "~/lib/events/emit.server";
import {
  runListDocumentSharing,
  type DocumentSharingOut,
  runSetDocumentSharing,
  runDeleteProjectDocument,
  runSetFileSharing,
  runDeleteProjectFile,
  CurationNotFoundError,
  CurationForbiddenError,
  CurationInvalidError,
} from "~/mcp/tools/document-curation";

// $transaction sits alongside the model namespaces, so it needs its own entry
// rather than being caught by the index signature.
const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
> & { $transaction: ReturnType<typeof vi.fn> };
const ME = "user-1";
const PID = "proj-1";
const PAGE = {
  id: "pg-1",
  title: "Retro",
  workspaceType: "Project",
  workspaceId: PID,
  archivedAt: null,
  partnerVisible: false,
  publicVisible: false,
  pinnedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(true);
  mockPrisma.page.findUnique.mockResolvedValue(PAGE);
  mockPrisma.page.count.mockResolvedValue(0);
  mockPrisma.page.update.mockResolvedValue({
    partnerVisible: true,
    publicVisible: false,
    pinnedAt: null,
  });
  mockPrisma.page.findUniqueOrThrow = vi.fn().mockResolvedValue({ partnerVisible: true, publicVisible: false });
  mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
});

describe("list_document_sharing", () => {
  it("returns the audience flags list_project_pages doesn't carry", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: PID });
    mockPrisma.page.findMany.mockResolvedValue([
      {
        id: "pg-1",
        title: "Weekly update",
        kind: "FreeForm",
        partnerVisible: true,
        publicVisible: false,
        pinnedAt: new Date(),
        archivedAt: null,
      },
      {
        id: "pg-2",
        title: "Team meeting notes",
        kind: "Folder",
        partnerVisible: false,
        publicVisible: false,
        pinnedAt: null,
        archivedAt: null,
      },
    ]);
    mockPrisma.page.count = vi.fn().mockResolvedValue(2);

    const out = (await runListDocumentSharing(ME, { projectId: PID, kind: "pages" })) as Extract<
      DocumentSharingOut,
      { kind: "pages" }
    >;
    expect(out).not.toHaveProperty("files");
    expect(out.pages[0]).toMatchObject({ partnerVisible: true, pinned: true });
    expect(out.pages[1]).toMatchObject({ kind: "Folder" });
    expect(out.page).toMatchObject({ hasMore: false, nextCursor: null, total: 2 });
    expect(mockPrisma.page.findMany.mock.calls[0][0].where).toMatchObject({ archivedAt: null });
    expect(mockPrisma.projectFile.findMany).not.toHaveBeenCalled();
  });

  it("walks pages by offset with an id tiebreak", async () => {
    const row = (id: string) => ({
      id,
      title: id,
      kind: "FreeForm",
      partnerVisible: false,
      publicVisible: false,
      pinnedAt: null,
      archivedAt: null,
    });
    mockPrisma.project.findUnique.mockResolvedValue({ id: PID });
    mockPrisma.page.count = vi.fn().mockResolvedValue(2);
    mockPrisma.page.findMany.mockResolvedValueOnce([row("a"), row("b")]);
    const first = (await runListDocumentSharing(ME, { projectId: PID, kind: "pages", limit: 1 })) as Extract<
      DocumentSharingOut,
      { kind: "pages" }
    >;
    expect(first.pages.map((p) => p.id)).toEqual(["a"]);
    expect(first.page.hasMore).toBe(true);
    expect(mockPrisma.page.findMany.mock.calls.at(-1)![0].orderBy).toEqual([
      { position: "asc" },
      { id: "asc" },
    ]);
    mockPrisma.page.findMany.mockResolvedValueOnce([row("b")]);
    const second = (await runListDocumentSharing(ME, {
      projectId: PID,
      kind: "pages",
      limit: 1,
      cursor: first.page.nextCursor!,
    })) as Extract<DocumentSharingOut, { kind: "pages" }>;
    expect(mockPrisma.page.findMany.mock.calls.at(-1)![0]).toMatchObject({ skip: 1, take: 2 });
    expect(second.pages.map((p) => p.id)).toEqual(["b"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("walks files by keyset on createdAt and id", async () => {
    const row = (id: string) => ({
      id,
      title: id,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      partnerVisible: true,
      archivedAt: null,
      currentVersion: { fileName: "spec.pdf", sizeBytes: 1024 },
    });
    mockPrisma.project.findUnique.mockResolvedValue({ id: PID });
    mockPrisma.projectFile.count = vi.fn().mockResolvedValue(2);
    mockPrisma.projectFile.findMany.mockResolvedValueOnce([row("f-1"), row("f-2")]);
    const first = (await runListDocumentSharing(ME, { projectId: PID, kind: "files", limit: 1 })) as Extract<
      DocumentSharingOut,
      { kind: "files" }
    >;
    expect(first).not.toHaveProperty("pages");
    expect(first.files[0]).toMatchObject({ partnerVisible: true, fileName: "spec.pdf" });
    expect(first.page).toMatchObject({ hasMore: true, total: 2 });
    mockPrisma.projectFile.findMany.mockResolvedValueOnce([row("f-2")]);
    const second = (await runListDocumentSharing(ME, {
      projectId: PID,
      kind: "files",
      limit: 1,
      cursor: first.page.nextCursor!,
    })) as Extract<DocumentSharingOut, { kind: "files" }>;
    const args = mockPrisma.projectFile.findMany.mock.calls.at(-1)![0];
    expect(args.orderBy).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
    expect(args.where.AND[1].OR).toHaveLength(2);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("rejects a missing kind and a bad cursor", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: PID });
    await expect(
      runListDocumentSharing(ME, { projectId: PID } as never),
    ).rejects.toThrow(CurationInvalidError);
    await expect(
      runListDocumentSharing(ME, { projectId: PID, kind: "files", cursor: "nope" }),
    ).rejects.toThrow(/Invalid cursor/);
  });

  it("refuses someone with no edit access to the project", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: PID });
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(runListDocumentSharing(ME, { projectId: PID, kind: "pages" })).rejects.toThrow(
      CurationForbiddenError,
    );
  });
});

describe("set_document_sharing", () => {
  it("changes only the flags passed", async () => {
    await runSetDocumentSharing(ME, { pageId: "pg-1", partnerVisible: true });
    const data = mockPrisma.page.update.mock.calls[0][0].data;
    expect(data).toEqual({ partnerVisible: true });
    expect(data).not.toHaveProperty("publicVisible");
  });

  it("audits partner and public changes with the actions the UI uses", async () => {
    await runSetDocumentSharing(ME, { pageId: "pg-1", partnerVisible: true, publicVisible: true });
    const actions = vi.mocked(logAuditEvent).mock.calls.map((c) => c[0].action);
    expect(actions).toEqual(["page.partner-visibility", "page.public-visibility"]);
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenNthCalledWith(1, mockPrisma, expect.objectContaining({
      type: "document.visibility_changed",
      entityId: "pg-1",
      actor: { kind: "member", userId: ME },
      data: { field: "partnerVisible", value: true },
    }));
    expect(emit).toHaveBeenNthCalledWith(2, mockPrisma, expect.objectContaining({ data: { field: "publicVisible", value: true } }));
  });

  it("leaves pinning to manage_page: no pinned input, no pinnedAt write", async () => {
    await runSetDocumentSharing(ME, { pageId: "pg-1", partnerVisible: false, pinned: true } as never);
    expect(mockPrisma.page.update.mock.calls[0][0].data).toEqual({ partnerVisible: false });
  });

  it("refuses sharing an archived document", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ ...PAGE, archivedAt: new Date() });
    await expect(
      runSetDocumentSharing(ME, { pageId: "pg-1", partnerVisible: true }),
    ).rejects.toThrow(/Archived/);
  });

  it("refuses a page outside a project workspace", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ ...PAGE, workspaceType: "Lab", workspaceId: null });
    await expect(
      runSetDocumentSharing(ME, { pageId: "pg-1", partnerVisible: true }),
    ).rejects.toThrow(CurationNotFoundError);
  });

  it("rejects a call with no flags", async () => {
    await expect(runSetDocumentSharing(ME, { pageId: "pg-1" })).rejects.toThrow(
      /Nothing to change/,
    );
  });
});

describe("trashing a project document", () => {
  beforeEach(() => {
    vi.mocked(trashPage).mockResolvedValue({ archivedDescendants: 0 });
  });

  it("archives and stops sharing at the same time", async () => {
    const res = await runDeleteProjectDocument(ME, { pageId: "pg-1" });
    expect(res).toEqual({ ok: true, archivedDescendants: 0 });
    expect(trashPage).toHaveBeenCalledWith({
      pageId: "pg-1",
      actorId: ME,
      via: "mcp",
      data: {
        partnerVisible: false,
        publicVisible: false,
        folderType: null,
        processType: null,
        processId: null,
      },
    });
    expect(mockPrisma.page.delete).not.toHaveBeenCalled();
  });

  it("never deletes: there is no permanent flag", async () => {
    await runDeleteProjectDocument(ME, { pageId: "pg-1", permanent: true } as never);
    expect(mockPrisma.page.delete).not.toHaveBeenCalled();
    expect(mockPrisma.collabDocument.deleteMany).not.toHaveBeenCalled();
  });

  it("trashes a folder's whole subtree and unshares it instead of refusing", async () => {
    vi.mocked(trashPage).mockResolvedValue({ archivedDescendants: 3 });
    const res = await runDeleteProjectDocument(ME, { pageId: "pg-1" });
    expect(res).toEqual({ ok: true, archivedDescendants: 3 });
    expect(trashPage).toHaveBeenCalledWith(
      expect.objectContaining({
        pageId: "pg-1",
        data: expect.objectContaining({ partnerVisible: false, publicVisible: false }),
      }),
    );
  });

  it("trashes nothing for someone who isn't staffed on the project", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(runDeleteProjectDocument(ME, { pageId: "pg-1" })).rejects.toThrow(CurationForbiddenError);
    expect(trashPage).not.toHaveBeenCalled();
  });

  it("refuses a document that is already in the trash", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ ...PAGE, archivedAt: new Date() });
    await expect(runDeleteProjectDocument(ME, { pageId: "pg-1" })).rejects.toThrow(CurationInvalidError);
  });
});

describe("file sharing and deletion", () => {
  const FILE = { id: "f-1", projectId: PID, archivedAt: null, title: "Spec" };

  it("shares a file with the partner org and audits it", async () => {
    mockPrisma.projectFile.findUnique.mockResolvedValue(FILE);
    const res = await runSetFileSharing(ME, { fileId: "f-1", partnerVisible: true });
    expect(res).toEqual({ ok: true, partnerVisible: true });
    expect(updateFile).toHaveBeenCalledWith({
      fileId: "f-1",
      actorId: ME,
      data: { partnerVisible: true },
      via: "mcp",
      auditMetadata: { projectId: PID },
    });
  });

  it("refuses sharing an archived file", async () => {
    mockPrisma.projectFile.findUnique.mockResolvedValue({ ...FILE, archivedAt: new Date() });
    await expect(
      runSetFileSharing(ME, { fileId: "f-1", partnerVisible: true }),
    ).rejects.toThrow(CurationInvalidError);
  });

  it("archives rather than destroying a file, and unshares it", async () => {
    mockPrisma.projectFile.findUnique.mockResolvedValue(FILE);
    const res = await runDeleteProjectFile(ME, { fileId: "f-1" });
    expect(res).toEqual({ ok: true, alreadyArchived: false });
    expect(trashFile).toHaveBeenCalledWith({
      fileId: "f-1",
      actorId: ME,
      via: "mcp",
      extra: { partnerVisible: false },
    });
    expect(mockPrisma.projectFile.delete).not.toHaveBeenCalled();
  });

  it("is idempotent on an already-archived file", async () => {
    mockPrisma.projectFile.findUnique.mockResolvedValue({ ...FILE, archivedAt: new Date() });
    const res = await runDeleteProjectFile(ME, { fileId: "f-1" });
    expect(res).toEqual({ ok: true, alreadyArchived: true });
    expect(trashFile).not.toHaveBeenCalled();
  });

  it("404s on an unknown file", async () => {
    mockPrisma.projectFile.findUnique.mockResolvedValue(null);
    await expect(runDeleteProjectFile(ME, { fileId: "ghost" })).rejects.toThrow(
      CurationNotFoundError,
    );
  });
});

__txBefore(() => {
  (__txDb as any).$transaction = vi.fn((arg: any) => (typeof arg === "function" ? arg(__txDb) : Promise.all(arg)));
});
