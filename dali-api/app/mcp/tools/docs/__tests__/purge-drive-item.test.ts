import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/drive/lib/drive-trash.server", () => ({ purgeTrashed: vi.fn() }));

import { purgeTrashed } from "~/drive/lib/drive-trash.server";
import { PURGE_DRIVE_ITEM_TOOL_DEF, runPurgeDriveItem } from "../purge-drive-item";
import { toolAnnotations } from "~/mcp/tool-policy";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("purge_drive_item", () => {
  it("is a destructive write tool", () => {
    expect(PURGE_DRIVE_ITEM_TOOL_DEF.requiredScope).toBe("mcp:write");
    expect(PURGE_DRIVE_ITEM_TOOL_DEF.inputSchema.required).toEqual(["type", "id"]);
    expect(toolAnnotations(PURGE_DRIVE_ITEM_TOOL_DEF as never).destructiveHint).toBe(true);
  });

  it("deletes through the trash service as the caller, over MCP, and says how many items went", async () => {
    vi.mocked(purgeTrashed).mockResolvedValue({ ok: true, items: 5 });
    expect(await runPurgeDriveItem("u1", { type: "folder", id: "f1" })).toEqual({ ok: true, items: 5 });
    expect(purgeTrashed).toHaveBeenCalledWith({ userId: "u1", type: "folder", id: "f1", via: "mcp" });
  });

  it.each([
    [403, "Forbidden"],
    [404, "Not found"],
    [400, "Only items in the trash can be deleted for good. Trash it first."],
    [409, "This folder holds a form. Delete the form first."],
  ])("raises the service's refusal with status %s", async (status, error) => {
    vi.mocked(purgeTrashed).mockResolvedValue({ ok: false, status, error });
    await expect(runPurgeDriveItem("u1", { type: "doc", id: "p1" })).rejects.toMatchObject({ status, message: error });
  });
});
