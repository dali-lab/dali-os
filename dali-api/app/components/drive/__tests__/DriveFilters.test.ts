import { describe, expect, it } from "vitest";
import { driveFilterState, pickedTerm, pickedType } from "~/components/drive/DriveFilters";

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

describe("term filter", () => {
  it("shows the selected term as a filter and none for all terms", () => {
    expect(driveFilterState("all", [], "t26s")).toEqual([{ columnKey: "term", values: ["t26s"] }]);
    expect(driveFilterState("all", [], "all")).toEqual([]);
  });

  it("shows every term when the term pill is removed", () => {
    expect(pickedTerm([], "t26s")).toBe("all");
  });

  it("keeps the newest term when a second is picked", () => {
    expect(pickedTerm(["t26s", "t25f"], "t26s")).toBe("t25f");
  });
});
