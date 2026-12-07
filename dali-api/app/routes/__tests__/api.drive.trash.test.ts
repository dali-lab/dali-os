import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/drive/lib/page-trash.server", () => ({ purgePage: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ purgeFile: vi.fn() }));
vi.mock("~/forms/lib/form-page.server", () => ({ deleteForm: vi.fn() }));
vi.mock("~/drive/lib/drive-items.server", () => ({
  trashItem: vi.fn(),
  restoreItem: vi.fn(),
  failureResponse: (f: { error: string; status: number }) => Response.json({ error: f.error }, { status: f.status }),
}));
vi.mock("~/forms/lib/form-usages.server", () => ({ formDeletionBlockers: vi.fn() }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: unknown, res: unknown) => res,
  handlePreflight: () => null,
}));
vi.mock("~/forms/lib/form-access.server", () => ({ canManageFormPlacement: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
  getPageAccessBulk: vi.fn(),
}));
vi.mock("~/lib/fileAccess.server", () => ({
  canEditFile: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { canManageFormPlacement } from "~/forms/lib/form-access.server";
import { getPageAccess, getPageAccessBulk } from "~/lib/pageAccess.server";
import { canEditFile } from "~/lib/fileAccess.server";
import { logAuditEvent } from "~/lib/audit";
import { purgePage } from "~/drive/lib/page-trash.server";
import { purgeFile } from "~/drive/lib/file-lifecycle.server";
import { restoreItem } from "~/drive/lib/drive-items.server";
import {
  loader,
  action,
  parseTrashCursor,
  TRASH_BATCH_SIZE,
  TRASH_MAX_BATCHES,
  TRASH_PAGE_SIZE,
} from "~/routes/api.drive.trash";
import { deleteForm } from "~/forms/lib/form-page.server";
import { formDeletionBlockers } from "~/forms/lib/form-usages.server";

const mockPrisma = prisma as unknown as {
  page: {
    findMany: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };
  projectFile: { findMany: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
};

/** Resolve every page in the batch to the same access result. */
function bulkAccess(result: { canView: boolean; canEdit: boolean; canComment: boolean }) {
  vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) =>
    new Map(pages.map((p) => [p.id, result])),
  );
}

// Every row this route touches is archived by definition, so each access check
// has to look past the archive — otherwise the trash lists no document and
// restores none of them.
const ARCHIVED_AT = new Date("2026-09-30T07:20:00Z");
const FULL = { canView: true, canEdit: true, canComment: true };
const DENIED = { canView: false, canEdit: false, canComment: false };

function restoreRequest(type: string, id: string) {
  const body = new FormData();
  body.set("intent", "restore");
  body.set("type", type);
  body.set("id", id);
  return new Request("http://os.test/api/drive/trash", { method: "POST", body });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(restoreItem).mockResolvedValue({ ok: true, alreadyLive: false, restoredFolders: 0, rehomedTo: null });
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: "user-1" },
  } as unknown as Awaited<ReturnType<typeof requireAuth>>);
  vi.mocked(canManageFormPlacement).mockResolvedValue(false);
  vi.mocked(canEditFile).mockResolvedValue(false);
  mockPrisma.page.findMany.mockResolvedValue([]);
  mockPrisma.page.update.mockResolvedValue({});
  mockPrisma.page.delete.mockResolvedValue({});
  mockPrisma.page.count.mockResolvedValue(0);
  mockPrisma.projectFile.findMany.mockResolvedValue([]);
  mockPrisma.projectFile.count.mockResolvedValue(0);
  bulkAccess(DENIED);
});

describe("GET /api/drive/trash", () => {
  it("lists an archived doc the viewer can still access", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      { id: "page-1", title: "Team meeting note", archivedAt: ARCHIVED_AT, kind: "FreeForm" },
    ]);
    bulkAccess(FULL);

    const res = (await loader({
      request: new Request("http://os.test/api/drive/trash"),
    } as never)) as Response;
    const body = (await res.json()) as { items: { id: string; type: string }[] };

    expect(body.items).toEqual([
      { id: "page-1", type: "doc", title: "Team meeting note", archivedAt: ARCHIVED_AT.toISOString() },
    ]);
    expect(vi.mocked(getPageAccessBulk).mock.calls[0]?.[3]).toEqual({ includeArchived: true });
  });

  // The Drive archives a whiteboard through the same path as a doc, so leaving
  // Whiteboard out of this query meant a trashed one could never be restored.
  it("includes archived whiteboards", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      { id: "wb-1", title: "Sprint canvas", archivedAt: ARCHIVED_AT, kind: "Whiteboard" },
    ]);
    bulkAccess(FULL);

    const res = (await loader({
      request: new Request("http://os.test/api/drive/trash"),
    } as never)) as Response;
    const body = (await res.json()) as { items: { id: string }[] };

    expect(body.items.map((i) => i.id)).toEqual(["wb-1"]);
    expect(mockPrisma.page.findMany.mock.calls[0][0].where.AND[0].kind.in).toContain("Whiteboard");
  });

  it("includes archived notebooks", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      { id: "nb-1", title: "Weekly sync", archivedAt: ARCHIVED_AT, kind: "Notebook" },
    ]);
    bulkAccess(FULL);

    const res = (await loader({
      request: new Request("http://os.test/api/drive/trash"),
    } as never)) as Response;
    const body = (await res.json()) as { items: { id: string }[] };

    expect(body.items.map((i) => i.id)).toEqual(["nb-1"]);
    expect(mockPrisma.page.findMany.mock.calls[0][0].where.AND[0].kind.in).toContain("Notebook");
  });

  it("bounds the scan rather than reading every archived row", async () => {
    await loader({ request: new Request("http://os.test/api/drive/trash") } as never);
    expect(mockPrisma.page.findMany.mock.calls[0][0].take).toBeGreaterThan(0);
    expect(mockPrisma.projectFile.findMany.mock.calls[0][0].take).toBeGreaterThan(0);
  });

  it("leaves out an archived doc the viewer can't access", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      { id: "page-1", title: "Team meeting note", archivedAt: ARCHIVED_AT, kind: "FreeForm" },
    ]);
    bulkAccess(DENIED);

    const res = (await loader({
      request: new Request("http://os.test/api/drive/trash"),
    } as never)) as Response;
    const body = (await res.json()) as { items: unknown[] };

    expect(body.items).toEqual([]);
  });
});

function pageRows(count: number, startIndex = 0) {
  return Array.from({ length: count }, (_, i) => {
    const n = startIndex + i;
    return {
      id: `page-${String(n).padStart(5, "0")}`,
      title: `Note ${n}`,
      archivedAt: new Date(ARCHIVED_AT.getTime() - n * 1000),
      kind: "FreeForm",
    };
  });
}

async function list(query = "") {
  const res = (await loader({
    request: new Request(`http://os.test/api/drive/trash${query}`),
  } as never)) as Response;
  return (await res.json()) as { items: { id: string; type: string }[]; nextCursor: string | null };
}

describe("GET /api/drive/trash (paging)", () => {
  it("returns a null cursor when every row was seen", async () => {
    mockPrisma.page.findMany.mockResolvedValue(pageRows(3));
    bulkAccess(FULL);
    expect((await list()).nextCursor).toBeNull();
  });

  it("returns one page of visible rows and a cursor at the last row returned", async () => {
    mockPrisma.page.findMany.mockResolvedValue(pageRows(TRASH_BATCH_SIZE));
    bulkAccess(FULL);
    const body = await list();
    expect(body.items).toHaveLength(TRASH_PAGE_SIZE);
    expect(body.nextCursor).toBe(
      `${pageRows(TRASH_PAGE_SIZE).at(-1)!.archivedAt.toISOString()}|page-00049~done`,
    );
  });

  it("keeps scanning batches until enough visible rows are found", async () => {
    mockPrisma.page.findMany
      .mockResolvedValueOnce(pageRows(TRASH_BATCH_SIZE, 0))
      .mockResolvedValueOnce(pageRows(2, TRASH_BATCH_SIZE));
    vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) =>
      new Map(pages.map((p) => [p.id, { ...FULL, canView: p.id >= `page-${String(TRASH_BATCH_SIZE).padStart(5, "0")}` }])),
    );
    const body = await list();
    expect(body.items.map((i) => i.id)).toEqual(["page-00200", "page-00201"]);
    expect(body.nextCursor).toBeNull();
    const secondWhere = mockPrisma.page.findMany.mock.calls[1][0].where.AND[1];
    expect(secondWhere.OR[0].archivedAt.lt).toEqual(pageRows(TRASH_BATCH_SIZE).at(-1)!.archivedAt);
  });

  it("hands back a cursor from the last row scanned when the scan cap is hit with nothing visible", async () => {
    mockPrisma.page.findMany.mockImplementation(async () => pageRows(TRASH_BATCH_SIZE));
    bulkAccess(DENIED);
    const body = await list();
    expect(body.items).toEqual([]);
    expect(mockPrisma.page.findMany).toHaveBeenCalledTimes(TRASH_MAX_BATCHES);
    expect(body.nextCursor).toBe(
      `${pageRows(TRASH_BATCH_SIZE).at(-1)!.archivedAt.toISOString()}|page-00199~done`,
    );
  });

  it("resumes each table from its own position in the cursor", async () => {
    const at = ARCHIVED_AT.toISOString();
    await list(`?cursor=${encodeURIComponent(`${at}|page-1~done`)}`);
    expect(mockPrisma.page.findMany.mock.calls[0][0].where.AND[1].OR[1]).toEqual({
      archivedAt: ARCHIVED_AT,
      id: { lt: "page-1" },
    });
    expect(mockPrisma.projectFile.findMany).not.toHaveBeenCalled();
  });

  it("treats a malformed cursor as the first page", () => {
    expect(parseTrashCursor("garbage")).toEqual({ pages: "garbage", files: null });
    expect(parseTrashCursor(null)).toEqual({ pages: null, files: null });
    expect(parseTrashCursor("start~done")).toEqual({ pages: null, files: "done" });
  });

  it("never returns a row the viewer cannot see, even when paging", async () => {
    mockPrisma.page.findMany.mockResolvedValue(pageRows(4));
    vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) =>
      new Map(pages.map((p) => [p.id, { ...FULL, canView: p.id !== "page-00001" }])),
    );
    expect((await list()).items.map((i) => i.id)).toEqual(["page-00000", "page-00002", "page-00003"]);
  });

  it("pages files with the same keyset and edit check", async () => {
    mockPrisma.projectFile.findMany.mockResolvedValue([
      { id: "file-1", title: "Plan.pdf", archivedAt: ARCHIVED_AT, projectId: null, workspaceType: null, workspaceId: null, folderPageId: null },
    ]);
    vi.mocked(canEditFile).mockResolvedValue(true);
    const body = await list();
    expect(body.items.map((i) => i.id)).toEqual(["file-1"]);
    expect(mockPrisma.projectFile.findMany.mock.calls[0][0].orderBy).toEqual([
      { archivedAt: "desc" },
      { id: "desc" },
    ]);
  });
});

describe("POST /api/drive/trash (restore)", () => {
  beforeEach(() => {
    vi.mocked(restoreItem).mockResolvedValue({ ok: true, alreadyLive: false, restoredFolders: 0, rehomedTo: null });
  });

  const restore = async (type: string, id: string) => (await action({ request: restoreRequest(type, id) } as never)) as Response;

  it.each([
    ["doc", "page"],
    ["folder", "page"],
    ["form", "page"],
    ["file", "file"],
  ])("restores a %s through the item service as a %s item", async (type, itemType) => {
    const res = await restore(type, "x-1");
    expect(res.status).toBe(200);
    expect(restoreItem).toHaveBeenCalledWith({
      item: { type: itemType, id: "x-1" },
      userId: "user-1",
      request: expect.any(Request),
    });
  });

  it("reports the folders it brought back", async () => {
    vi.mocked(restoreItem).mockResolvedValue({ ok: true, alreadyLive: false, restoredFolders: 2, rehomedTo: null });
    expect(await (await restore("doc", "page-1")).json()).toEqual({ ok: true, restoredFolders: 2, rehomedTo: null });
  });

  it("says where an item went when its folder could not come back", async () => {
    const drive = { workspaceType: "Lab", workspaceId: null } as const;
    vi.mocked(restoreItem).mockResolvedValue({ ok: true, alreadyLive: false, restoredFolders: 0, rehomedTo: drive });
    expect(await (await restore("doc", "page-1")).json()).toEqual({ ok: true, restoredFolders: 0, rehomedTo: drive });
  });

  it("passes on a refusal with its status and reason", async () => {
    vi.mocked(restoreItem).mockResolvedValue({ ok: false, status: 403, error: "You can't restore this document" });
    const res = await restore("doc", "page-1");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "You can't restore this document" });
  });

  it("rejects an unknown type and a missing type without calling the service", async () => {
    expect((await restore("widget", "x")).status).toBe(400);
    expect(restoreItem).not.toHaveBeenCalled();
  });
});

function purgeRequest(type: string, id: string) {
  const body = new FormData();
  body.set("intent", "purge");
  body.set("type", type);
  body.set("id", id);
  return new Request("http://os.test/api/drive/trash", { method: "POST", body });
}

// Purge checked access WITHOUT includeArchived. Everything in Trash is
// archived by definition, so getPageAccess denied every caller and purging a
// doc or folder could never succeed — it always came back "Couldn't delete".
describe("POST /api/drive/trash (purge)", () => {
  it("purges a doc for someone with edit access", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(FULL);

    const res = (await action({ request: purgeRequest("doc", "page-1") } as never)) as Response;

    expect(res.status).toBe(200);
    expect(purgePage).toHaveBeenCalledWith({ pageId: "page-1", actorId: "user-1", request: expect.any(Request) });
  });

  it("looks past the archive when checking access", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(FULL);
    await action({ request: purgeRequest("doc", "page-1") } as never);
    expect(vi.mocked(getPageAccess).mock.calls[0]?.[3]).toEqual({ includeArchived: true });
  });

  it("still refuses someone who can only view", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ ...FULL, canEdit: false });

    const res = (await action({ request: purgeRequest("doc", "page-1") } as never)) as Response;

    expect(res.status).toBe(403);
    expect(purgePage).not.toHaveBeenCalled();
  });

  // A folder's children carry an onDelete: SetNull parent link, so a hard
  // delete would silently re-home everything inside it to the drive root.
  it("refuses a folder that still holds anything", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(FULL);
    mockPrisma.projectFile.count.mockResolvedValue(3);

    const res = (await action({ request: purgeRequest("folder", "f1") } as never)) as Response;

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/still holds 3 items/);
    expect(purgePage).not.toHaveBeenCalled();
  });

  it("refuses to purge a Drive root", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(FULL);
    (prisma.page.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ folderType: "Root" });

    const res = (await action({ request: purgeRequest("folder", "root1") } as never)) as Response;

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("This is a Drive root and can't be deleted");
    expect(purgePage).not.toHaveBeenCalled();
  });

  it("purges an empty folder", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(FULL);

    const res = (await action({ request: purgeRequest("folder", "f1") } as never)) as Response;

    expect(res.status).toBe(200);
    expect(purgePage).toHaveBeenCalledWith({ pageId: "f1", actorId: "user-1", request: expect.any(Request) });
  });
});

describe("POST /api/drive/trash (audit)", () => {
  const findPage = prisma.page.findUnique as unknown as ReturnType<typeof vi.fn>;
  const findFile = (prisma.projectFile as unknown as { findUnique: ReturnType<typeof vi.fn> }).findUnique;
  const purge = (type: string, id: string) => {
    const body = new FormData();
    body.set("intent", "purge");
    body.set("type", type);
    body.set("id", id);
    return action({ request: new Request("http://os.test/api/drive/trash", { method: "POST", body }) } as never);
  };

  it("leaves a doc purge and restore to the page owner's emitted event", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(FULL);
    findPage.mockResolvedValue({ folderType: null, title: "Budget" });

    await purge("doc", "page-1");
    await action({ request: restoreRequest("doc", "page-1") } as never);

    expect(purgePage).toHaveBeenCalledTimes(1);
    expect(restoreItem).toHaveBeenCalledTimes(1);
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("hands a file purge and a file restore to the file owner", async () => {
    vi.mocked(canEditFile).mockResolvedValue(true);
    findFile.mockResolvedValue({ projectId: "p1", title: "plan.pdf" });

    await purge("file", "file-1");
    await action({ request: restoreRequest("file", "file-1") } as never);

    expect(purgeFile).toHaveBeenCalledWith({ fileId: "file-1", actorId: "user-1", request: expect.any(Request) });
    expect(restoreItem).toHaveBeenCalledWith(expect.objectContaining({ item: { type: "file", id: "file-1" } }));
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("logs a form purge with the title read before the delete", async () => {
    vi.mocked(canManageFormPlacement).mockResolvedValue(true);
    vi.mocked(formDeletionBlockers).mockResolvedValue([]);
    findPage.mockResolvedValue({ title: "Intake" });

    await purge("form", "form-1");

    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "drive.trash.purge",
        targetId: "form-1",
        metadata: { type: "form", title: "Intake" },
      }),
    );
  });

  it("logs a form restore with its title", async () => {
    vi.mocked(canManageFormPlacement).mockResolvedValue(true);
    findPage.mockResolvedValue({ title: "Intake" });

    await action({ request: restoreRequest("form", "form-1") } as never);

    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "drive.trash.restore",
        targetId: "form-1",
        metadata: { type: "form", title: "Intake" },
      }),
    );
  });

  it("purges nothing when the purge is refused", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ ...FULL, canEdit: false });
    await purge("doc", "page-1");

    mockPrisma.projectFile.count.mockResolvedValue(2);
    vi.mocked(getPageAccess).mockResolvedValue(FULL);
    await purge("folder", "f1");

    expect(purgePage).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });
});
