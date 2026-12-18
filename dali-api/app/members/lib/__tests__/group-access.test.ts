import { describe, expect, it } from "vitest";
import { canEditGroup } from "~/members/lib/group-access";

const custom = { type: "Static" as const, systemKey: null, staticMemberIds: ["ada", "grace"] };

describe("canEditGroup", () => {
  it("lets a member of a custom group change it", () => {
    expect(canEditGroup(custom, { userId: "ada", manageAll: false })).toBe(true);
  });

  it("refuses someone outside the group", () => {
    expect(canEditGroup(custom, { userId: "alan", manageAll: false })).toBe(false);
  });

  it("lets the person who made a custom group change it without being in it", () => {
    expect(canEditGroup({ ...custom, createdById: "alan" }, { userId: "alan", manageAll: false })).toBe(true);
    expect(canEditGroup({ ...custom, createdById: "alan" }, { userId: "linus", manageAll: false })).toBe(false);
  });

  it("lets Core and Admin change any custom group", () => {
    expect(canEditGroup(custom, { userId: "alan", manageAll: true })).toBe(true);
  });

  it.each([
    ["an auto group", { ...custom, systemKey: "core" }],
    ["a dynamic group", { ...custom, type: "Dynamic" as const }],
  ])("never allows edits to %s", (_label, group) => {
    expect(canEditGroup(group, { userId: "ada", manageAll: true })).toBe(false);
  });
});
