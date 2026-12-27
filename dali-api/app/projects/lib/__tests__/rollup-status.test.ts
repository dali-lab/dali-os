import { describe, expect, it } from "vitest";
import type { TaskStatus } from "~/generated/prisma/client";
import { epicRollup, rollupStatus, storyRollup, withOverride } from "~/projects/lib/rollup-status";

const r = (...s: TaskStatus[]) => rollupStatus(s);

describe("rollupStatus", () => {
  it("is Backlog with no children", () => {
    expect(r()).toBe("Backlog");
  });

  it("ignores Cancelled children and is Cancelled only when every child is", () => {
    expect(r("Cancelled", "Cancelled")).toBe("Cancelled");
    expect(r("Cancelled", "Done")).toBe("Done");
    expect(r("Cancelled", "Todo")).toBe("Todo");
  });

  it("is Done when every live child is Done", () => {
    expect(r("Done", "Done", "Cancelled")).toBe("Done");
  });

  it("is In review when live children are only In review and Done, with at least one In review", () => {
    expect(r("InReview", "Done")).toBe("InReview");
    expect(r("InReview")).toBe("InReview");
  });

  it("is In progress for any In progress child", () => {
    expect(r("InProgress", "Todo")).toBe("InProgress");
    expect(r("InProgress", "Done")).toBe("InProgress");
  });

  it("is In progress when In review sits beside open work", () => {
    expect(r("InReview", "Todo")).toBe("InProgress");
  });

  it("is In progress for a mix of Done and open", () => {
    expect(r("Done", "Todo")).toBe("InProgress");
    expect(r("Done", "Backlog")).toBe("InProgress");
  });

  it("is Backlog when every live child is Backlog", () => {
    expect(r("Backlog", "Backlog", "Cancelled")).toBe("Backlog");
  });

  it("is To do for To do, or To do beside Backlog", () => {
    expect(r("Todo", "Todo")).toBe("Todo");
    expect(r("Todo", "Backlog")).toBe("Todo");
  });
});

describe("overrides", () => {
  it("lets an override win and reports both values", () => {
    expect(withOverride("InProgress", "Done")).toEqual({ computed: "InProgress", override: "Done", effective: "Done" });
    expect(withOverride("InProgress", null)).toEqual({ computed: "InProgress", override: null, effective: "InProgress" });
    expect(withOverride("Todo", undefined).override).toBeNull();
  });

  it("rolls a story up from its tasks", () => {
    expect(storyRollup(["Done", "Done"], null).effective).toBe("Done");
    expect(storyRollup(["Done", "Todo"], "Cancelled").effective).toBe("Cancelled");
  });

  it("rolls an epic up from the effective status of its stories and its loose tasks", () => {
    const epic = epicRollup({ storyEffective: ["Done", "Done"], looseTaskStatuses: [] }, null);
    expect(epic.effective).toBe("Done");
    const withOpenLoose = epicRollup({ storyEffective: ["Done"], looseTaskStatuses: ["Todo"] }, null);
    expect(withOpenLoose.effective).toBe("InProgress");
  });

  it("counts a story override toward the epic", () => {
    const stories = [storyRollup(["Todo"], "Done").effective, storyRollup(["Done"], null).effective];
    expect(epicRollup({ storyEffective: stories, looseTaskStatuses: [] }, null).effective).toBe("Done");
  });

  it("an epic override beats a computed Done", () => {
    expect(epicRollup({ storyEffective: ["Done"], looseTaskStatuses: [] }, "Cancelled").effective).toBe("Cancelled");
  });
});
