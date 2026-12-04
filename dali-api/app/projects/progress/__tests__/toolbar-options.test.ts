import { describe, expect, it } from "vitest";
import { cardFieldOptions, displayControls, toggleLabel } from "../toolbar-options";

describe("display controls", () => {
  it("offers Status, Story, Owner on standard boards", () => {
    const c = displayControls("Standard", "board")!;
    expect(c.groupBy.map((g) => g.value)).toEqual(["status", "story", "owner"]);
    expect(c.toggles).toEqual(["showEmptyGroups", "showDone"]);
    expect(c.cardFields.map((f) => f.key)).toEqual(["parent", "owner", "deadline", "carry"]);
  });

  it("offers Status and Owner on the Core board with no parent field", () => {
    const c = displayControls("CoreBoard", "board")!;
    expect(c.groupBy.map((g) => g.value)).toEqual(["status", "owner"]);
    expect(c.cardFields.map((f) => f.key)).toEqual(["owner", "deadline", "carry"]);
  });

  it("offers Status, Offering, Owner on the Education board and labels the parent Offering", () => {
    const c = displayControls("EducationBoard", "board")!;
    expect(c.groupBy.map((g) => g.value)).toEqual(["status", "offering", "owner"]);
    expect(cardFieldOptions("EducationBoard")[0]).toEqual({ key: "parent", label: "Offering" });
    expect(c.cardFields.map((f) => f.key)).not.toContain("carry");
  });

  it("offers Status, Initiative, Owner on the outreach board and calls Show done Show declined", () => {
    const c = displayControls("AlumniOutreach", "board")!;
    expect(c.groupBy.map((g) => g.value)).toEqual(["status", "initiative", "owner"]);
    expect(c.toggles).toEqual(["showEmptyGroups", "showDone"]);
    expect(toggleLabel("AlumniOutreach", "showDone")).toBe("Show declined");
    expect(toggleLabel("Standard", "showDone")).toBe("Show done");
    expect(toggleLabel("AlumniOutreach", "showEmptyGroups")).toBe("Show empty groups");
  });

  it("offers the outreach list columns in order", () => {
    expect(displayControls("AlumniOutreach", "list")!.columns.map((x) => x.label)).toEqual([
      "Alum",
      "Initiative",
      "Role",
      "Status",
      "Last email",
      "Owner",
    ]);
  });

  it("offers column toggles and Show done on the list, with Epic and Moved count on standard boards", () => {
    const c = displayControls("Standard", "list")!;
    expect(c.groupBy).toEqual([]);
    expect(c.toggles).toEqual(["showDone"]);
    const keys = c.columns.map((x) => x.key);
    expect(keys).toContain("epic");
    expect(keys).toContain("moved");
    expect(keys).not.toContain("task");
  });

  it("has no display controls on the timeline", () => {
    expect(displayControls("Standard", "timeline")).toBeNull();
  });
});
