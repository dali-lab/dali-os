import { describe, expect, it } from "vitest";
import { pickedValue, staffingFilterState } from "../StaffingFilters";

describe("staffingFilterState", () => {
  it("lists the picked domain", () => {
    expect(staffingFilterState("d1")).toEqual([{ columnKey: "domain", values: ["d1"] }]);
  });

  it("has no domain pill when no domain is picked", () => {
    expect(staffingFilterState("")).toEqual([]);
  });
});

describe("pickedValue", () => {
  it("falls back when the column is emptied", () => {
    expect(pickedValue([], "d1", "")).toBe("");
    expect(pickedValue([], "t26s", "t26s")).toBe("t26s");
  });

  it("keeps the newest pick when a second value is added", () => {
    expect(pickedValue(["d1", "d2"], "d1", "")).toBe("d2");
  });
});
