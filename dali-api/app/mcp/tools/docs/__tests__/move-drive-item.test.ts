import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/drive/lib/drive-items.server", () => ({
  moveItem: vi.fn(),
  failureParts: vi.fn(async (f: { error?: string; status?: number }) => ({ error: f.error, status: f.status })),
}));

import { moveItem } from "~/drive/lib/drive-items.server";
import { MOVE_DRIVE_ITEM_TOOL, runMoveDriveItem } from "../move-drive-item";

const place = { workspaceType: "Lab" as const, workspaceId: null, parentPageId: null };
const moved = (over: Record<string, unknown> = {}) => ({
  ok: true as const,
  from: place,
  to: place,
  workspaceChanged: false,
  renamedTo: null,
  descendants: 0,
  files: 0,
  clearedReceivers: [],
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(moveItem).mockResolvedValue(moved());
});

describe("move_drive_item", () => {
  it("requires the mcp:write scope and describes the real behavior", () => {
    expect(MOVE_DRIVE_ITEM_TOOL.requiredScope).toBe("mcp:write");
    expect(MOVE_DRIVE_ITEM_TOOL.description).not.toMatch(/email template|unplace/i);
  });

  it.each(["file", "form"] as const)("moves a %s through the same service as the web, as the caller", async (itemType) => {
    await runMoveDriveItem("u1", { itemType, itemId: "x1", destFolderPageId: "folder1" });
    expect(moveItem).toHaveBeenCalledWith({
      item: { type: itemType, id: "x1" },
      userId: "u1",
      via: "mcp",
      target: { folderId: "folder1" },
    });
  });

  it("puts the item at the top of its own drive when no folder is given", async () => {
    await runMoveDriveItem("u1", { itemType: "form", itemId: "x1" });
    expect(vi.mocked(moveItem).mock.calls[0][0].target).toEqual({ folderId: null });
  });

  it("reports a change of drive and a numbered name", async () => {
    vi.mocked(moveItem).mockResolvedValue(moved({ workspaceChanged: true, renamedTo: "report (2).pdf" }));
    expect(await runMoveDriveItem("u1", { itemType: "file", itemId: "x1", destFolderPageId: "f" })).toEqual({
      ok: true,
      workspaceChanged: true,
      renamedTo: "report (2).pdf",
    });
  });

  it("passes on the service's refusal with its status", async () => {
    vi.mocked(moveItem).mockResolvedValue({ ok: false, status: 400, error: "Core items stay in Core" });
    await expect(runMoveDriveItem("u1", { itemType: "file", itemId: "x1", destFolderPageId: "f" })).rejects.toMatchObject({
      status: 400,
      message: "Core items stay in Core",
    });
  });
});
