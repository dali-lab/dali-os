import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/forms/lib/form-page.server", () => ({ deleteForm: vi.fn() }));
vi.mock("~/drive/lib/drive-items.server", () => ({
  trashItem: vi.fn(),
  restoreItem: vi.fn(),
  failureResponse: (f: { error: string; status: number }) => Response.json({ error: f.error }, { status: f.status }),
}));
vi.mock("~/forms/lib/form-usages.server", () => ({ formDeletionBlockers: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: unknown, res: unknown) => res,
  handlePreflight: () => null,
}));
vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
  getPageAccessBulk: vi.fn(),
}));
vi.mock("~/lib/fileAccess.server", () => ({ canEditFile: vi.fn() }));
vi.mock("~/forms/lib/form-access.server", () => ({
  canManageFormPlacement: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { canManageFormPlacement } from "~/forms/lib/form-access.server";
import { deleteForm } from "~/forms/lib/form-page.server";
import { trashItem, restoreItem } from "~/drive/lib/drive-items.server";
import { formDeletionBlockers } from "~/forms/lib/form-usages.server";
import { logAuditEvent } from "~/lib/audit";
import { loader, action } from "~/routes/api.drive.trash";

const mockPrisma = prisma as unknown as {
  projectFile: { findMany: ReturnType<typeof vi.fn> };
  page: { findMany: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
};
const ARCHIVED_AT = new Date("2026-09-30T07:20:00Z");
const formPage = { id: "form-1", title: "Intake", archivedAt: ARCHIVED_AT, kind: "Form", parentPageId: "folder-1" };
const docPage = { id: "doc-1", title: "Note", archivedAt: ARCHIVED_AT, kind: "FreeForm", parentPageId: null };

function post(fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return action({ request: new Request("http://os.test/api/drive/trash", { method: "POST", body }) } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "user-1" } } as never);
  mockPrisma.page.findMany.mockResolvedValue([]);
  mockPrisma.projectFile.findMany.mockResolvedValue([]);
  vi.mocked(trashItem).mockResolvedValue({ ok: true, alreadyInTrash: false, archivedDescendants: 0, archivedFiles: 0 });
  vi.mocked(restoreItem).mockResolvedValue({ ok: true, alreadyLive: false, restoredFolders: 0, rehomedTo: null });
});

describe("GET /api/drive/trash (forms)", () => {
  const list = async () =>
    ((await (loader({ request: new Request("http://os.test/api/drive/trash") } as never) as Promise<Response>)).json()) as Promise<{
      items: { id: string; type: string; parentFolderId: string | null }[];
    }>;

  it("runs Form pages through the same batched page access as docs", async () => {
    mockPrisma.page.findMany.mockResolvedValue([formPage, docPage]);
    vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) =>
      new Map(pages.map((p) => [p.id, { canView: true, canEdit: false, canComment: false }])),
    );
    const body = await list();
    expect(body.items.map((i) => [i.id, i.type, i.parentFolderId]).sort()).toEqual([
      ["doc-1", "doc", null],
      ["form-1", "form", "folder-1"],
    ]);
    const batch = vi.mocked(getPageAccessBulk).mock.calls[0];
    expect(batch[1].map((p) => p.id).sort()).toEqual(["doc-1", "form-1"]);
    expect(batch[3]).toEqual({ includeArchived: true });
  });

  it("hides a form the viewer cannot view", async () => {
    mockPrisma.page.findMany.mockResolvedValue([formPage, docPage]);
    vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) =>
      new Map(pages.map((p) => [p.id, { canView: p.id !== "form-1", canEdit: false, canComment: false }])),
    );
    expect((await list()).items.map((i) => i.id)).toEqual(["doc-1"]);
  });

});

describe("POST /api/drive/trash (forms)", () => {
  it("archives and restores through the item service as a form, and purges on the form's own access", async () => {
    vi.mocked(canManageFormPlacement).mockResolvedValue(true);
    vi.mocked(formDeletionBlockers).mockResolvedValue([]);
    expect((await post({ intent: "archive-form", id: "form-1" })).status).toBe(200);
    expect((await post({ intent: "restore", type: "form", id: "form-1" })).status).toBe(200);
    expect((await post({ intent: "purge", type: "form", id: "form-1" })).status).toBe(200);
    expect(trashItem).toHaveBeenCalledWith({ item: { type: "form", id: "form-1" }, userId: "user-1", request: expect.any(Request) });
    expect(restoreItem).toHaveBeenCalledWith({ item: { type: "page", id: "form-1" }, userId: "user-1", request: expect.any(Request) });
    expect(canManageFormPlacement).toHaveBeenCalledWith("user-1", "form-1", expect.any(Request));
    expect(deleteForm).toHaveBeenCalledWith("form-1", expect.any(String), { request: expect.any(Request) });
  });

  it("logs archive-form, restore and purge against the form id", async () => {
    vi.mocked(canManageFormPlacement).mockResolvedValue(true);
    mockPrisma.page.findUnique.mockResolvedValue({ title: "Intake" });
    vi.mocked(formDeletionBlockers).mockResolvedValue([]);
    await post({ intent: "archive-form", id: "form-1" });
    await post({ intent: "restore", type: "form", id: "form-1" });
    await post({ intent: "purge", type: "form", id: "form-1" });
    expect(vi.mocked(logAuditEvent).mock.calls.map(([e]) => [e.action, e.userId, e.targetId, e.metadata])).toEqual([
      ["drive.trash.archive-form", "user-1", "form-1", { type: "form", title: "Intake" }],
      ["drive.trash.restore", "user-1", "form-1", { type: "form", title: "Intake" }],
      ["drive.trash.purge", "user-1", "form-1", { type: "form", title: "Intake" }],
    ]);
  });

  it("does not log an archive of a form that was already in Trash", async () => {
    vi.mocked(trashItem).mockResolvedValue({ ok: true, alreadyInTrash: true, archivedDescendants: 0, archivedFiles: 0 });
    expect((await post({ intent: "archive-form", id: "form-1" })).status).toBe(200);
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("refuses to purge a form that is still in use", async () => {
    vi.mocked(canManageFormPlacement).mockResolvedValue(true);
    vi.mocked(formDeletionBlockers).mockResolvedValue(["the 26F application"]);
    expect((await post({ intent: "purge", type: "form", id: "form-1" })).status).toBe(409);
    expect(deleteForm).not.toHaveBeenCalled();
  });

  it("passes on the service's refusal for archive and restore and logs nothing", async () => {
    vi.mocked(trashItem).mockResolvedValue({ ok: false, status: 403, error: "You can't remove this form" });
    vi.mocked(restoreItem).mockResolvedValue({ ok: false, status: 403, error: "You can't restore this document" });
    expect((await post({ intent: "archive-form", id: "form-1" })).status).toBe(403);
    expect((await post({ intent: "restore", type: "form", id: "form-1" })).status).toBe(403);
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("refuses a purge when the page is not editable", async () => {
    vi.mocked(canManageFormPlacement).mockResolvedValue(false);
    expect((await post({ intent: "purge", type: "form", id: "form-1" })).status).toBe(403);
    expect(deleteForm).not.toHaveBeenCalled();
  });
});
