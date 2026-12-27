import { describe, expect, it } from "vitest";
import { driveFilterState, pickedType } from "~/components/drive/DriveFilters";

describe("driveFilterState", () => {
  it("has no filters when type is all and no tags are picked", () => {
    expect(driveFilterState("all", [])).toEqual([]);
  });

  it("lists the type and the picked tags as separate columns", () => {
    expect(driveFilterState("doc", ["a", "b"])).toEqual([
      { columnKey: "type", values: ["doc"] },
      { columnKey: "tag", values: ["a", "b"] },
    ]);
  });
});

describe("pickedType", () => {
  it("returns all when the type column is cleared", () => {
    expect(pickedType([], "doc")).toBe("all");
  });

  it("keeps the newest pick when a second type is added", () => {
    expect(pickedType(["doc", "file"], "doc")).toBe("file");
  });

  it("keeps the only value when nothing else was added", () => {
    expect(pickedType(["doc"], "doc")).toBe("doc");
  });
});
