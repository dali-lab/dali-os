import { describe, expect, it } from "vitest";
import { canRenameInPlace, entryDisabledReason, menuEntries } from "~/components/drive/item-menu";
import type { DriveItem } from "~/drive/lib/drive.server";

const at = new Date("2026-01-01T00:00:00Z");
const base = { id: "i", title: "T", parentFolderId: null, updatedAt: at, href: "/x" };
const item = (type: string, extra: Record<string, unknown> = {}) =>
  ({ ...base, type, iconEmoji: null, ...extra }) as DriveItem;
const all = { share: true, favorite: true, partner: true };
const none = { share: false, favorite: false, partner: false };

describe("menuEntries", () => {
  it("offers Download on files, even read-only, and on nothing else", () => {
    expect(menuEntries(item("file"), none)).toContain("download");
    expect(menuEntries(item("file"), { ...none, readOnly: true })).toContain("download");
    for (const type of ["doc", "folder", "form", "agreement", "rubric"]) {
      expect(menuEntries(item(type), all)).not.toContain("download");
    }
  });

  it("offers the full set for a page", () => {
    expect(menuEntries(item("doc"), all)).toEqual([
      "open",
      "favorite",
      "share",
      "partner",
      "rename",
      "move",
      "delete",
    ]);
  });

  it("offers Favorite and Share on a form", () => {
    const entries = menuEntries(item("form"), all);
    expect(entries).toContain("favorite");
    expect(entries).toContain("share");
    expect(menuEntries(item("form"), { ...all, favorite: false })).not.toContain("favorite");
    expect(menuEntries(item("form"), { ...none })).not.toContain("share");
  });

  it("offers Share on files, after Download, when the row can share", () => {
    expect(menuEntries(item("file"), all)).toEqual(["open", "download", "share", "partner", "rename", "move", "delete"]);
    expect(menuEntries(item("file"), none)).not.toContain("share");
  });

  it("does not offer Share on agreements or rubrics", () => {
    for (const type of ["agreement", "rubric"]) {
      expect(menuEntries(item(type), all)).not.toContain("share");
    }
  });

  it("still offers no Favorite on a file, agreement or rubric", () => {
    for (const type of ["file", "agreement", "rubric"]) {
      expect(menuEntries(item(type), all)).not.toContain("favorite");
    }
  });

  it("leaves Rename, Move and Delete off in a read-only space", () => {
    expect(menuEntries(item("doc"), { ...all, readOnly: true })).toEqual([
      "open",
      "favorite",
      "share",
      "partner",
    ]);
    expect(menuEntries(item("file"), { ...none, readOnly: true })).toEqual(["open", "download"]);
  });

  it("keeps a file's menu in order", () => {
    expect(menuEntries(item("file"), none)).toEqual(["open", "download", "rename", "move", "delete"]);
    expect(menuEntries(item("agreement"), none)).toEqual(["open", "rename", "move"]);
    expect(menuEntries(item("rubric"), none)).toEqual(["open", "move"]);
  });
});

describe("menuEntries by capability", () => {
  const can = (over: Record<string, boolean>) => ({ edit: true, organize: true, delete: true, share: true, ...over });

  it("hides Share when the viewer cannot share the item", () => {
    expect(menuEntries(item("doc", { can: can({ share: false }) }), all)).not.toContain("share");
    expect(menuEntries(item("doc", { can: can({}) }), all)).toContain("share");
  });

  it("treats an item with no capabilities as allowed", () => {
    expect(menuEntries(item("doc"), all)).toContain("share");
    expect(entryDisabledReason(item("doc"), "move")).toBeNull();
  });

  it("explains why Rename, Move and Delete are off", () => {
    const view = item("doc", { can: can({ edit: false, organize: false, delete: false }) });
    expect(entryDisabledReason(view, "rename")).toBe("You can view this but not rename it");
    expect(entryDisabledReason(view, "move")).toBe("You can view this but not move it");
    expect(entryDisabledReason(view, "delete")).toBe("You can view this but not delete it");
    expect(entryDisabledReason(view, "open")).toBeNull();
  });

  it("checks each action on its own capability", () => {
    const moveOnly = item("doc", { can: can({ edit: false, delete: false }) });
    expect(entryDisabledReason(moveOnly, "move")).toBeNull();
    expect(entryDisabledReason(moveOnly, "rename")).not.toBeNull();
  });

  it("offers only Open on a project or course row", () => {
    expect(menuEntries(item("folder", { system: true }), all)).toEqual(["open"]);
  });
});

describe("menuEntries: Copy to", () => {
  const withCopy = { ...all, copy: true };

  it("offers Copy to for documents, folders and files when Drive spaces is on, before Rename and Move", () => {
    expect(menuEntries(item("doc"), withCopy)).toEqual(["open", "favorite", "share", "partner", "copy", "rename", "move", "delete"]);
    expect(menuEntries(item("folder"), withCopy)).toContain("copy");
    expect(menuEntries(item("file"), withCopy)).toContain("copy");
  });

  it("is never offered with the flag off", () => {
    for (const type of ["doc", "folder", "file"]) expect(menuEntries(item(type), all)).not.toContain("copy");
  });

  it("stays on a read-only item, where Move and Rename are left off", () => {
    expect(menuEntries(item("doc"), { ...withCopy, readOnly: true })).toContain("copy");
  });

  it("is left off notebooks, forms, agreements, rubrics and system folders", () => {
    expect(menuEntries(item("doc", { isNotebook: true }), withCopy)).not.toContain("copy");
    for (const type of ["form", "agreement", "rubric"]) expect(menuEntries(item(type), withCopy)).not.toContain("copy");
    expect(menuEntries(item("folder", { system: true }), withCopy)).toEqual(["open"]);
  });
});

describe("canRenameInPlace", () => {
  const can = (edit: boolean) => ({ edit, organize: edit, delete: edit, share: edit });
  it("never renames a project or course row, even for someone who can file into it", () => {
    expect(canRenameInPlace(item("folder", { system: true, can: can(true) }))).toBe(false);
  });
  it("renames a folder or document the viewer can edit, and nothing they cannot", () => {
    expect(canRenameInPlace(item("folder", { can: can(true) }))).toBe(true);
    expect(canRenameInPlace(item("doc", { can: can(true) }))).toBe(true);
    expect(canRenameInPlace(item("doc", { can: can(false) }))).toBe(false);
  });
});
