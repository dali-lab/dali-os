import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/cors", () => ({ withCors: (_r: unknown, res: unknown) => res, handlePreflight: () => null }));
vi.mock("~/drive/lib/drive-items.server", () => ({
  renameItem: vi.fn(),
  trashItem: vi.fn(),
  failureResponse: (f: { error: string; status: number }) => Response.json({ error: f.error }, { status: f.status }),
}));

import { requireLabMemberSession } from "~/lib/auth";
import { renameItem, trashItem } from "~/drive/lib/drive-items.server";
import { action } from "~/routes/api.drive.items";

const call = async (body: unknown, method = "POST") => {
  const res: Response = await action({
    request: new Request("http://localhost/api/drive/items", {
      method,
      ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    }),
  } as never);
  return { status: res.status, json: await res.json() };
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(renameItem).mockResolvedValue({ ok: true, title: "Plans 2" });
  vi.mocked(trashItem).mockResolvedValue({ ok: true, alreadyInTrash: false, archivedDescendants: 2, archivedFiles: 1 });
});

describe("POST /api/drive/items", () => {
  it("renames through the item service as the caller and reports the stored title", async () => {
    const out = await call({ action: "rename", item: { type: "file", id: "f1" }, title: "  Plans " });
    expect(out).toEqual({ status: 200, json: { ok: true, title: "Plans 2" } });
    expect(renameItem).toHaveBeenCalledWith({
      item: { type: "file", id: "f1" },
      userId: "u1",
      request: expect.any(Request),
      title: "Plans",
    });
  });

  it("trashes through the item service and reports what went with the item", async () => {
    const out = await call({ action: "trash", item: { type: "page", id: "p1" } });
    expect(out).toEqual({ status: 200, json: { ok: true, archivedDescendants: 2, archivedFiles: 1 } });
    expect(trashItem).toHaveBeenCalledWith({ item: { type: "page", id: "p1" }, userId: "u1", request: expect.any(Request) });
  });

  it("passes on a refusal with its status and reason", async () => {
    vi.mocked(trashItem).mockResolvedValue({ ok: false, status: 404, error: "Document not found" });
    expect(await call({ action: "trash", item: { type: "page", id: "p1" } })).toEqual({
      status: 404,
      json: { error: "Document not found" },
    });
  });

  it("rejects other methods, non-members, unknown actions or item types, and a blank title", async () => {
    expect((await call({}, "GET")).status).toBe(405);
    expect((await call({ action: "purge", item: { type: "page", id: "p1" } })).status).toBe(400);
    expect((await call({ action: "trash", item: { type: "agreement", id: "a1" } })).status).toBe(400);
    expect((await call({ action: "rename", item: { type: "page", id: "p1" }, title: "  " })).status).toBe(400);
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: Response.json({ error: "no" }, { status: 401 }) } as never);
    expect((await call({ action: "trash", item: { type: "page", id: "p1" } })).status).toBe(401);
    expect(renameItem).not.toHaveBeenCalled();
    expect(trashItem).not.toHaveBeenCalled();
  });
});
