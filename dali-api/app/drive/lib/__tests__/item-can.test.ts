import { describe, expect, it } from "vitest";
import { canDo, cannotDeleteReason, cannotMoveReason, cannotRenameReason, FULL_CAN, NO_CAN, toCan, withCanById, withFileCan } from "~/drive/lib/item-can";
import { acceptsDrops, canDrag } from "~/components/drive/drop-zone";
import type { DriveItem } from "~/drive/lib/drive.server";

const folder = (can?: object) => ({ type: "folder", id: "f", title: "F", parentFolderId: null, can }) as unknown as DriveItem;
const doc = (can?: object) => ({ type: "doc", id: "d", title: "D", parentFolderId: null, can }) as unknown as DriveItem;

describe("canDo", () => {
  it("reads the named capability and allows an item that has none", () => {
    expect(canDo({ can: { ...NO_CAN, edit: true } }, "edit")).toBe(true);
    expect(canDo({ can: { ...NO_CAN, edit: true } }, "delete")).toBe(false);
    expect(canDo({}, "organize")).toBe(true);
  });

  it("explains each refusal in plain words", () => {
    expect(cannotMoveReason({ can: NO_CAN })).toBe("You can view this but not move it");
    expect(cannotRenameReason({ can: NO_CAN })).toBe("You can view this but not rename it");
    expect(cannotDeleteReason({ can: NO_CAN })).toBe("You can view this but not delete it");
    expect(cannotMoveReason({ can: FULL_CAN })).toBeNull();
  });

  it("copies only the four capabilities the client uses", () => {
    expect(toCan({ view: true, edit: true, organize: false, delete: false, share: true } as Parameters<typeof toCan>[0])).toEqual({ edit: true, organize: false, delete: false, share: true });
  });
});

describe("withFileCan and withCanById", () => {
  const items = [
    { id: "fold", type: "folder", parentFolderId: null, can: NO_CAN },
    { id: "in", type: "file", parentFolderId: "fold" },
    { id: "loose", type: "file", parentFolderId: null },
    { id: "page", type: "doc", parentFolderId: null },
  ];

  it("gives a file its folder's capabilities and a loose file the fallback", () => {
    const out = withFileCan(items, FULL_CAN);
    expect(out.find((i) => i.id === "in")?.can).toEqual(NO_CAN);
    expect(out.find((i) => i.id === "loose")?.can).toEqual(FULL_CAN);
    expect(out.find((i) => i.id === "page")?.can).toBeUndefined();
  });

  it("attaches capabilities by id and leaves the rest alone", () => {
    const out = withCanById([{ id: "a" }, { id: "b" }], new Map([["a", FULL_CAN]]));
    expect(out).toEqual([{ id: "a", can: FULL_CAN }, { id: "b" }]);
  });
});

describe("drag and drop capabilities", () => {
  it("lets an item be dragged only when the viewer may move it", () => {
    expect(canDrag(doc({ ...NO_CAN, organize: true }))).toBe(true);
    expect(canDrag(doc(NO_CAN))).toBe(false);
    expect(canDrag(doc())).toBe(true);
  });

  it("accepts a drop only on a folder the viewer may add to", () => {
    expect(acceptsDrops(folder({ ...NO_CAN, edit: true }))).toBe(true);
    expect(acceptsDrops(folder(NO_CAN))).toBe(false);
    expect(acceptsDrops(doc({ ...NO_CAN, edit: true }))).toBe(false);
  });
});
