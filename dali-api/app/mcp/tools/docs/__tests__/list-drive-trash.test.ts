import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/drive/lib/drive-trash.server", () => ({ listTrash: vi.fn() }));

import { listTrash } from "~/drive/lib/drive-trash.server";
import { LIST_DRIVE_TRASH_TOOL, runListDriveTrash } from "~/mcp/tools/docs/list-drive-trash";

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  type: "doc",
  title: id,
  parentFolderId: null,
  archivedAt: "2026-01-01T00:00:00.000Z",
  inside: 0,
  drive: "lab",
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listTrash).mockResolvedValue({ items: [], nextCursor: null });
});

describe("list_drive_trash", () => {
  it("requires the mcp:read scope and takes a drive and the usual paging", () => {
    expect(LIST_DRIVE_TRASH_TOOL.requiredScope).toBe("mcp:read");
    expect(Object.keys(LIST_DRIVE_TRASH_TOOL.inputSchema.properties).sort()).toEqual(["cursor", "drive", "limit"]);
  });

  it("returns the service's list as the caller, with the usual page object", async () => {
    vi.mocked(listTrash).mockResolvedValue({ items: [row("a", { type: "folder", inside: 7 })], nextCursor: "next" } as never);
    const out = await runListDriveTrash("u1", { drive: "mine", cursor: "c1", limit: 20 });
    expect(listTrash).toHaveBeenCalledWith({ userId: "u1", drive: "mine", cursor: "c1", limit: 20 });
    expect(out).toEqual({
      page: { nextCursor: "next", hasMore: true, limit: 20 },
      items: [row("a", { type: "folder", inside: 7 })],
    });
  });

  it("uses the same page size as the web list by default, and caps a larger one", async () => {
    await runListDriveTrash("u1");
    expect(vi.mocked(listTrash).mock.calls[0][0]).toMatchObject({ drive: null, cursor: null, limit: 50 });
    await runListDriveTrash("u1", { limit: 5000 });
    expect(vi.mocked(listTrash).mock.calls[1][0].limit).toBe(200);
  });

  it("says there is no more when the service has no cursor left", async () => {
    expect((await runListDriveTrash("u1")).page).toEqual({ nextCursor: null, hasMore: false, limit: 50 });
  });
});
