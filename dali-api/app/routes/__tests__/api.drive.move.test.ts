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

import { requireAuth } from "~/lib/auth";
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
