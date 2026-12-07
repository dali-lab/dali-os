import { afterEach, describe, expect, it, vi } from "vitest";
import { isPageItem, moveDriveItem } from "~/components/drive/move-item";
import type { DriveItem } from "~/drive/lib/drive.server";

const item = (type: string, id = "i1") =>
  ({ type, id, title: "T", parentFolderId: null, iconEmoji: null, updatedAt: new Date(), href: "/x" }) as DriveItem;

afterEach(() => vi.unstubAllGlobals());

function sent() {
  const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  return () => {
    const [url, init] = fetchMock.mock.calls[0];
    return { url, body: JSON.parse(init.body) };
  };
}

describe("moving a drive item", () => {
  it("treats docs and folders as pages, not files", () => {
    expect(isPageItem(item("doc"))).toBe(true);
    expect(isPageItem(item("folder"))).toBe(true);
    expect(isPageItem(item("file"))).toBe(false);
  });

  it.each([
    ["doc", "page"],
    ["folder", "page"],
    ["file", "file"],
    ["form", "form"],
    ["rubric", "rubric"],
    ["agreement", "agreement"],
  ])("sends a %s through the one drive move route as %s", async (type, itemType) => {
    const read = sent();
    await moveDriveItem(item(type, "x1"), "folder-2");
    expect(read()).toEqual({
      url: "/api/drive/move",
      body: { itemType, itemId: "x1", destFolderPageId: "folder-2" },
    });
  });

  it("names the destination drive for a top-level move", async () => {
    const read = sent();
    await moveDriveItem(item("file", "f1"), null, { workspaceType: "Project", workspaceId: "p1" });
    expect(read().body).toEqual({
      itemType: "file",
      itemId: "f1",
      destFolderPageId: null,
      destDrive: { workspaceType: "Project", workspaceId: "p1" },
    });
  });
});
