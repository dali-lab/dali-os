import { describe, expect, it } from "vitest";
import type { DriveItem } from "~/drive/lib/drive.server";
import { folderDescendants, listingAt } from "../browser-items";

const item = (over: Partial<DriveItem> & { id: string; title: string }): DriveItem =>
  ({ type: "doc", parentFolderId: null, updatedAt: new Date("2026-01-01T00:00:00Z"), ...over }) as DriveItem;

const items = [
  item({ id: "f1", title: "Folder", type: "folder" }),
  item({ id: "d1", title: "Beta", parentFolderId: "f1" }),
  item({ id: "n1", title: "Alpha", parentFolderId: "f1", isNotebook: true }),
  item({ id: "f2", title: "Inner", type: "folder", parentFolderId: "f1" }),
  item({ id: "d2", title: "Root doc" }),
];
const sort = { key: "name", dir: "asc" } as const;

describe("listingAt", () => {
  it("lists only the children of the folder", () => {
    expect(listingAt(items, "f1", "all", sort).map((i) => i.id)).toEqual(["f2", "n1", "d1"]);
    expect(listingAt(items, null, "all", sort).map((i) => i.id)).toEqual(["f1", "d2"]);
  });

  it("keeps folders under a type filter and drops other types", () => {
    expect(listingAt(items, "f1", "notebook", sort).map((i) => i.id)).toEqual(["f2", "n1"]);
  });

  it("sorts folders first and honors the direction", () => {
    expect(listingAt(items, "f1", "all", { key: "name", dir: "desc" }).map((i) => i.id)).toEqual(["f2", "d1", "n1"]);
  });

  it("returns an empty list for an empty folder", () => {
    expect(listingAt(items, "f2", "all", sort)).toEqual([]);
  });
});

describe("folderDescendants", () => {
  it("includes the folder itself and every nested folder, not files", () => {
    const nested = [...items, item({ id: "f3", title: "Deep", type: "folder", parentFolderId: "f2" })];
    expect([...folderDescendants(nested, "f1")].sort()).toEqual(["f1", "f2", "f3"]);
  });

  it("returns just the folder when it has no subfolders", () => {
    expect([...folderDescendants(items, "f2")]).toEqual(["f2"]);
  });

  it("does not include siblings or ancestors", () => {
    expect(folderDescendants(items, "f2").has("f1")).toBe(false);
  });
});
