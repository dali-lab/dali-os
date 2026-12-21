import { describe, expect, it } from "vitest";
import { cardFieldOptions, displayControls, newMenuOrder, toggleLabel, toolbarControls } from "../toolbar-options";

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

  it("gives Outline its own Display with columns and Show archived and no task controls", () => {
    const c = displayControls("Standard", "outline", { unified: true })!;
    expect(c.planColumns.map((x) => x.label)).toEqual(["Priority", "Status", "Sprints", "Tasks done", "Owner"]);
    expect(c.toggles).toEqual(["showArchived"]);
    expect(c.columns).toEqual([]);
    expect(c.groupBy).toEqual([]);
    expect(toggleLabel("Standard", "showArchived")).toBe("Show archived");
  });

  it("gives Timeline a Display with stories expanded and milestones, and none for Education or flag off", () => {
    const c = displayControls("Standard", "timeline", { unified: true })!;
    expect(c.toggles).toEqual(["expandStories", "showMilestones"]);
    expect(toggleLabel("Standard", "expandStories")).toBe("Show stories expanded");
    expect(toggleLabel("Standard", "showMilestones")).toBe("Show milestones");
    expect(displayControls("Standard", "timeline")).toBeNull();
    expect(displayControls("EducationBoard", "timeline", { unified: true })).toBeNull();
  });

  it("keeps the task list and board Display free of Plan controls", () => {
    for (const view of ["board", "list"] as const) {
      const c = displayControls("Standard", view, { unified: true })!;
      expect(c.planColumns).toEqual([]);
      expect(c.toggles).not.toContain("showArchived");
    }
  });
});

describe("toolbar controls", () => {
  it("puts the switches, period, Filter, Display and New in one order on every Standard view", () => {
    for (const view of ["board", "list", "timeline", "outline"] as const) {
      expect(toolbarControls("Standard", view)).toEqual(["side", "layout", "period", "filter", "display", "new"]);
    }
  });

  it("has no side switch for Core and Outreach, only the layout switch", () => {
    for (const kind of ["CoreBoard", "AlumniOutreach"] as const) {
      for (const view of ["board", "list"] as const) {
        expect(toolbarControls(kind, view)).toEqual(["layout", "period", "filter", "display", "new"]);
      }
    }
  });

  it("has no layout switch on the Education Plan", () => {
    expect(toolbarControls("EducationBoard", "timeline")).toEqual(["side", "period", "filter", "new"]);
    expect(toolbarControls("EducationBoard", "board")).toEqual(["side", "layout", "period", "filter", "display", "new"]);
  });

  it("orders the New menu by side", () => {
    expect(newMenuOrder("tasks")).toEqual(["task", "story", "epic"]);
    expect(newMenuOrder("plan")).toEqual(["epic", "story", "task"]);
  });
});
