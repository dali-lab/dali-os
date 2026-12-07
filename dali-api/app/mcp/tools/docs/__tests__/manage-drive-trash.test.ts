import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/drive/lib/drive-items.server", () => ({
  trashItem: vi.fn(),
  failureParts: vi.fn(async (f: { error?: string; status?: number }) => ({ error: f.error, status: f.status })),
}));
vi.mock("~/drive/lib/drive-trash.server", () => ({ restoreTrashed: vi.fn() }));

import { trashItem } from "~/drive/lib/drive-items.server";
import { restoreTrashed } from "~/drive/lib/drive-trash.server";
import { MANAGE_DRIVE_TRASH_TOOL_DEF, runManageDriveTrash } from "../manage-drive-trash";

const trashed = { ok: true as const, alreadyInTrash: false, archivedDescendants: 0, archivedFiles: 0 };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(trashItem).mockResolvedValue(trashed);
  vi.mocked(restoreTrashed).mockResolvedValue({ ok: true, alreadyLive: false, restoredFolders: 0, rehomedTo: null });
});

describe("manage_drive_trash", () => {
  it("requires the mcp:write scope and takes only trash and restore", () => {
    expect(MANAGE_DRIVE_TRASH_TOOL_DEF.requiredScope).toBe("mcp:write");
    const props = MANAGE_DRIVE_TRASH_TOOL_DEF.inputSchema.properties as Record<string, { enum?: string[] }>;
    expect(props.action.enum).toEqual(["trash", "restore"]);
  });

  it("needs a type and an id", async () => {
    await expect(runManageDriveTrash("u1", { action: "trash", type: "doc" } as never)).rejects.toMatchObject({ status: 400 });
    await expect(runManageDriveTrash("u1", { action: "purge", type: "doc", id: "p1" } as never)).rejects.toMatchObject({ status: 400 });
  });

  it.each([
    ["doc", "page"],
    ["folder", "page"],
    ["file", "file"],
    ["form", "form"],
  ] as const)("trashes a %s as a %s item as the caller, through the MCP", async (type, itemType) => {
    await runManageDriveTrash("u1", { action: "trash", type, id: "x1" });
    expect(trashItem).toHaveBeenCalledWith({ item: { type: itemType, id: "x1" }, userId: "u1", via: "mcp" });
  });

  it("reports what a page trash took with it", async () => {
    vi.mocked(trashItem).mockResolvedValue({ ...trashed, archivedDescendants: 3 });
    expect(await runManageDriveTrash("u1", { action: "trash", type: "folder", id: "f1" })).toEqual({
      ok: true,
      alreadyInTrash: false,
      archivedDescendants: 3,
    });
  });

  it("passes on a refusal with its status", async () => {
    vi.mocked(trashItem).mockResolvedValue({ ok: false, status: 403, error: "You can't edit this file" });
    await expect(runManageDriveTrash("u1", { action: "trash", type: "file", id: "f1" })).rejects.toMatchObject({
      name: "ManageDriveTrashError",
      status: 403,
      message: "You can't edit this file",
    });
  });

  it("restores through the service and reports the restored folders and a re-home", async () => {
    vi.mocked(restoreTrashed).mockResolvedValue({
      ok: true,
      alreadyLive: false,
      restoredFolders: 2,
      rehomedTo: null,
    });
    expect(await runManageDriveTrash("u1", { action: "restore", type: "doc", id: "p1" })).toEqual({
      ok: true,
      restoredFolders: 2,
    });
    vi.mocked(restoreTrashed).mockResolvedValue({
      ok: true,
      alreadyLive: false,
      restoredFolders: 0,
      rehomedTo: { workspaceType: "Lab", workspaceId: null },
    });
    expect(await runManageDriveTrash("u1", { action: "restore", type: "doc", id: "p1" })).toEqual({
      ok: true,
      rehomed: true,
      rehomedTo: { workspaceType: "Lab", workspaceId: null },
    });
    expect(restoreTrashed).toHaveBeenCalledWith({ type: "doc", id: "p1", userId: "u1", via: "mcp" });
  });

  it("passes on a restore refusal", async () => {
    vi.mocked(restoreTrashed).mockResolvedValue({ ok: false, status: 403, error: "You can't restore this document" });
    await expect(runManageDriveTrash("u1", { action: "restore", type: "doc", id: "p1" })).rejects.toMatchObject({ status: 403 });
  });
});
