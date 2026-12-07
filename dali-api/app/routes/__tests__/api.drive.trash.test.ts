import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { page: { findUnique: vi.fn() } } }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: unknown, res: unknown) => res,
  handlePreflight: () => null,
}));
vi.mock("~/drive/lib/drive-items.server", () => ({
  trashItem: vi.fn(),
  failureResponse: (f: { error: string; status: number }) => Response.json({ error: f.error }, { status: f.status }),
}));
vi.mock("~/drive/lib/drive-trash.server", () => ({
  listTrash: vi.fn(),
  restoreTrashed: vi.fn(),
  purgeTrashed: vi.fn(),
  emptyTrash: vi.fn(),
}));
vi.mock("~/jobs/drive-trash-purge.server", () => ({ trashRetentionDays: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { logAuditEvent } from "~/lib/audit";
import { trashItem } from "~/drive/lib/drive-items.server";
import { emptyTrash, listTrash, purgeTrashed, restoreTrashed } from "~/drive/lib/drive-trash.server";
import { trashRetentionDays } from "~/jobs/drive-trash-purge.server";
import { loader, action } from "~/routes/api.drive.trash";

const findPage = prisma.page.findUnique as unknown as ReturnType<typeof vi.fn>;

const get = (query = "") =>
  loader({ request: new Request(`http://os.test/api/drive/trash${query}`) } as never) as Promise<Response>;

function post(fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return action({ request: new Request("http://os.test/api/drive/trash", { method: "POST", body }) } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "user-1" } } as never);
  vi.mocked(listTrash).mockResolvedValue({ items: [], nextCursor: null });
  vi.mocked(trashRetentionDays).mockResolvedValue(null);
  vi.mocked(restoreTrashed).mockResolvedValue({ ok: true, alreadyLive: false, restoredFolders: 0, rehomedTo: null });
  vi.mocked(purgeTrashed).mockResolvedValue({ ok: true, items: 1 });
  vi.mocked(trashItem).mockResolvedValue({ ok: true, alreadyInTrash: false, archivedDescendants: 0, archivedFiles: 0 });
  findPage.mockResolvedValue({ title: "Intake" });
});

describe("GET /api/drive/trash", () => {
  it("says how long Trash keeps items only while automatic cleanup is on", async () => {
    vi.mocked(trashRetentionDays).mockResolvedValue(30);
    expect((await (await get()).json()).retentionDays).toBe(30);
    vi.mocked(trashRetentionDays).mockResolvedValue(null);
    expect((await (await get()).json()).retentionDays).toBeNull();
  });

  it("returns what the service lists for the viewer, passing the drive filter and cursor on", async () => {
    const listed = { items: [{ id: "a", type: "folder", title: "Research", inside: 7 }], nextCursor: "next" };
    vi.mocked(listTrash).mockResolvedValue(listed as never);
    const res = await get("?drive=project:p1&cursor=abc");
    expect(await res.json()).toEqual({ ...listed, retentionDays: null });
    expect(listTrash).toHaveBeenCalledWith({ userId: "user-1", request: expect.any(Request), drive: "project:p1", cursor: "abc" });
  });

  it("asks for every drive when none is named", async () => {
    await get();
    expect(vi.mocked(listTrash).mock.calls[0][0]).toMatchObject({ drive: null, cursor: null });
  });

  it("passes the auth failure through", async () => {
    const denied = new Response("no", { status: 401 });
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: denied } as never);
    expect(await get()).toBe(denied);
    expect(listTrash).not.toHaveBeenCalled();
  });
});

describe("POST /api/drive/trash (restore)", () => {
  it.each(["doc", "folder", "form", "file"])("restores a %s through the service", async (type) => {
    expect((await post({ intent: "restore", type, id: "x-1" })).status).toBe(200);
    expect(restoreTrashed).toHaveBeenCalledWith({ userId: "user-1", request: expect.any(Request), type, id: "x-1" });
  });

  it("reports the folders it brought back and where an item landed", async () => {
    const drive = { workspaceType: "Lab", workspaceId: null } as const;
    vi.mocked(restoreTrashed).mockResolvedValue({ ok: true, alreadyLive: false, restoredFolders: 2, rehomedTo: drive });
    expect(await (await post({ intent: "restore", type: "doc", id: "p" })).json()).toEqual({ ok: true, restoredFolders: 2, rehomedTo: drive });
  });

  it("passes on a refusal with its status and reason", async () => {
    vi.mocked(restoreTrashed).mockResolvedValue({ ok: false, status: 403, error: "You can't restore this document" });
    const res = await post({ intent: "restore", type: "doc", id: "p" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "You can't restore this document" });
  });

  it("rejects an unknown or missing type without calling the service", async () => {
    expect((await post({ intent: "restore", type: "widget", id: "x" })).status).toBe(400);
    expect((await post({ intent: "restore", id: "x" })).status).toBe(400);
    expect(restoreTrashed).not.toHaveBeenCalled();
  });

  it("logs a form restore with its title and leaves other restores to the owner's event", async () => {
    await post({ intent: "restore", type: "doc", id: "p" });
    expect(logAuditEvent).not.toHaveBeenCalled();
    await post({ intent: "restore", type: "form", id: "form-1" });
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "drive.trash.restore", targetId: "form-1", metadata: { type: "form", title: "Intake" } }),
    );
  });
});

describe("POST /api/drive/trash (purge)", () => {
  it("deletes through the service and says how many items went", async () => {
    vi.mocked(purgeTrashed).mockResolvedValue({ ok: true, items: 8 });
    expect(await (await post({ intent: "purge", type: "folder", id: "f" })).json()).toEqual({ ok: true, items: 8 });
    expect(purgeTrashed).toHaveBeenCalledWith({ userId: "user-1", request: expect.any(Request), type: "folder", id: "f" });
  });

  it("returns the reason and status of a refusal", async () => {
    vi.mocked(purgeTrashed).mockResolvedValue({ ok: false, status: 409, error: "This folder holds a form. Delete the form first." });
    const res = await post({ intent: "purge", type: "folder", id: "f" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This folder holds a form. Delete the form first." });
  });

  it("rejects a missing or unknown type", async () => {
    expect((await post({ intent: "purge", id: "x" })).status).toBe(400);
    expect((await post({ intent: "purge", type: "widget", id: "x" })).status).toBe(400);
    expect(purgeTrashed).not.toHaveBeenCalled();
  });
});

describe("POST /api/drive/trash (empty)", () => {
  it("empties through the service for everything, or one drive, needing no id", async () => {
    const emptied = { purged: 2, items: 9, skipped: 0, reason: null, more: false };
    vi.mocked(emptyTrash).mockResolvedValue(emptied);
    expect(await (await post({ intent: "empty" })).json()).toEqual({ ok: true, ...emptied });
    expect(vi.mocked(emptyTrash).mock.calls[0][0]).toMatchObject({ userId: "user-1", drive: null });
    await post({ intent: "empty", drive: "mine" });
    expect(vi.mocked(emptyTrash).mock.calls[1][0]).toMatchObject({ drive: "mine" });
  });

  it("is refused for someone who is not signed in", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response("no", { status: 401 }) } as never);
    expect((await post({ intent: "empty" })).status).toBe(401);
    expect(emptyTrash).not.toHaveBeenCalled();
  });
});

describe("POST /api/drive/trash (archive-form)", () => {
  it("trashes a form as a form and logs it against the form id", async () => {
    expect((await post({ intent: "archive-form", id: "form-1" })).status).toBe(200);
    expect(trashItem).toHaveBeenCalledWith({ item: { type: "form", id: "form-1" }, userId: "user-1", request: expect.any(Request) });
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "drive.trash.archive-form", targetId: "form-1", metadata: { type: "form", title: "Intake" } }),
    );
  });

  it("does not log a form that was already in Trash, and passes on a refusal", async () => {
    vi.mocked(trashItem).mockResolvedValueOnce({ ok: true, alreadyInTrash: true, archivedDescendants: 0, archivedFiles: 0 });
    await post({ intent: "archive-form", id: "form-1" });
    expect(logAuditEvent).not.toHaveBeenCalled();
    vi.mocked(trashItem).mockResolvedValueOnce({ ok: false, status: 403, error: "You can't remove this form" });
    expect((await post({ intent: "archive-form", id: "form-1" })).status).toBe(403);
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("rejects an unknown intent and a missing id, and any method but POST", async () => {
    expect((await post({ intent: "shred", id: "x" })).status).toBe(400);
    expect((await post({ intent: "restore", type: "doc" })).status).toBe(400);
    const put = await (action({ request: new Request("http://os.test/api/drive/trash", { method: "PUT" }) } as never) as Promise<Response>);
    expect(put.status).toBe(405);
  });
});
