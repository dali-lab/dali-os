import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: unknown, res: unknown) => res,
  handlePreflight: () => null,
}));
vi.mock("~/drive/lib/drive-items.server", () => ({
  moveItem: vi.fn(),
  failureResponse: (f: { error: string; status: number }) => Response.json({ error: f.error }, { status: f.status }),
}));

vi.mock("~/drive/lib/access-change.server", () => ({ previewMoveAccess: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { previewMoveAccess } from "~/drive/lib/access-change.server";
import { moveItem } from "~/drive/lib/drive-items.server";
import { action } from "~/routes/api.drive.move";

const place = { workspaceType: "Lab" as const, workspaceId: null, parentPageId: null };
const moved = {
  ok: true as const,
  from: place,
  to: { ...place, parentPageId: "folder" },
  workspaceChanged: true,
  renamedTo: "report (2).pdf",
  descendants: 0,
  files: 0,
  clearedReceivers: [],
};

const call = async (body: unknown, method = "POST") => {
  const res: Response = await action({
    request: new Request("http://localhost/api/drive/move", {
      method,
      ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    }),
  } as never);
  return { status: res.status, json: await res.json() };
};

const lastMove = () => vi.mocked(moveItem).mock.calls[0][0];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(moveItem).mockResolvedValue(moved);
});

describe("POST /api/drive/move", () => {
  it("rejects anything but POST and an unauthenticated caller", async () => {
    expect((await call({}, "GET")).status).toBe(405);
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: Response.json({ error: "no" }, { status: 401 }) } as never);
    expect((await call({ itemType: "file", itemId: "f1", destFolderPageId: null })).status).toBe(401);
    expect(moveItem).not.toHaveBeenCalled();
  });

  it("rejects an unknown item type and a missing id", async () => {
    expect((await call({ itemType: "email", itemId: "x", destFolderPageId: null })).status).toBe(400);
    expect((await call({ itemType: "file", itemId: "", destFolderPageId: null })).status).toBe(400);
    expect(moveItem).not.toHaveBeenCalled();
  });

  it.each(["page", "file", "form", "rubric", "agreement"] as const)("sends a %s through the one item service as the caller", async (itemType) => {
    const out = await call({ itemType, itemId: "x1", destFolderPageId: "folder" });
    expect(out.status).toBe(200);
    expect(lastMove()).toMatchObject({
      item: { type: itemType, id: "x1" },
      userId: "u1",
      target: { folderId: "folder", drive: null },
    });
  });

  it("reports what actually changed so a caller can be truthful", async () => {
    expect((await call({ itemType: "file", itemId: "f1", destFolderPageId: "folder" })).json).toEqual({
      ok: true,
      moved: {
        from: place,
        to: { ...place, parentPageId: "folder" },
        workspaceChanged: true,
        renamedTo: "report (2).pdf",
        descendants: 0,
        files: 0,
        clearedReceivers: [],
      },
    });
  });

  it("passes a destination drive for a top-level move, and drops the id for the lab", async () => {
    await call({ itemType: "file", itemId: "f1", destFolderPageId: null, destDrive: { workspaceType: "Project", workspaceId: "p1" } });
    expect(lastMove().target).toMatchObject({ folderId: null, drive: { workspaceType: "Project", workspaceId: "p1" } });
    await call({ itemType: "file", itemId: "f1", destFolderPageId: null, destDrive: { workspaceType: "Lab", workspaceId: "ignored" } });
    expect(vi.mocked(moveItem).mock.calls[1][0].target).toMatchObject({ drive: { workspaceType: "Lab", workspaceId: null } });
  });

  it("never accepts My Drive as a destination drive", async () => {
    const out = await call({ itemType: "file", itemId: "f1", destFolderPageId: null, destDrive: { workspaceType: "Member", workspaceId: "u1" } });
    expect(out.status).toBe(400);
    expect(moveItem).not.toHaveBeenCalled();
  });

  it("passes on a refusal with its status and reason", async () => {
    vi.mocked(moveItem).mockResolvedValue({ ok: false, status: 403, error: "You can't place items in that folder" });
    expect(await call({ itemType: "file", itemId: "f1", destFolderPageId: "folder" })).toEqual({
      status: 403,
      json: { error: "You can't place items in that folder" },
    });
  });
});

describe("POST /api/drive/move with preview", () => {
  const change = { changes: true, crossSpace: true, gains: [{ label: "Bike Share project team", count: 7 }], loses: [], keeps: [{ label: "You" }] };

  it("returns the access change and never moves anything", async () => {
    vi.mocked(previewMoveAccess).mockResolvedValue(change);
    const res = await call({ itemType: "page", itemId: "p1", destFolderPageId: "folder", preview: true });
    expect(res).toEqual({ status: 200, json: { ok: true, ...change } });
    expect(moveItem).not.toHaveBeenCalled();
  });

  it("previews the whole selection toward the same destination", async () => {
    vi.mocked(previewMoveAccess).mockResolvedValue(change);
    await call({
      itemType: "page",
      itemId: "p1",
      alsoItems: [{ itemType: "file", itemId: "f1" }],
      destFolderPageId: null,
      destDrive: { workspaceType: "Project", workspaceId: "proj" },
      preview: true,
    });
    expect(vi.mocked(previewMoveAccess).mock.calls[0][0]).toMatchObject({
      items: [{ type: "page", id: "p1" }, { type: "file", id: "f1" }],
      target: { folderId: null, drive: { workspaceType: "Project", workspaceId: "proj" } },
      userId: "u1",
    });
  });

  it("passes a refusal through", async () => {
    vi.mocked(previewMoveAccess).mockResolvedValue({ ok: false, status: 404, error: "Folder not found" });
    expect(await call({ itemType: "page", itemId: "p1", destFolderPageId: "gone", preview: true })).toEqual({
      status: 404,
      json: { error: "Folder not found" },
    });
    expect(moveItem).not.toHaveBeenCalled();
  });

  it("still moves when preview is absent", async () => {
    await call({ itemType: "page", itemId: "p1", destFolderPageId: "folder" });
    expect(previewMoveAccess).not.toHaveBeenCalled();
    expect(moveItem).toHaveBeenCalledTimes(1);
  });
});
