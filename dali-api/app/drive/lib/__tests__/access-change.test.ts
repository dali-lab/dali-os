import { describe, expect, it } from "vitest";
import { NO_ACCESS_CHANGE, accessChangeLine, diffAccess, mergeChanges, type AccessEntry } from "~/drive/lib/access-change";

const team = (name: string, count: number): AccessEntry => ({ key: `team:${name}`, label: `${name} project team`, count });
const lab: AccessEntry = { key: "lab", label: "Everyone in the lab" };
const person = (name: string): AccessEntry => ({ key: `user:${name}`, label: name });
const you: AccessEntry = { key: "user:me", label: "You" };

describe("diffAccess", () => {
  it("reports no change inside one folder chain", () => {
    const result = diffAccess({ from: [lab, person("Mary Reed")], to: [lab, person("Mary Reed")], own: [you], crossSpace: false });
    expect(result.changes).toBe(false);
    expect(result.gains).toEqual([]);
    expect(result.loses).toEqual([]);
  });

  it("lists people named on the destination folder as gains within one space", () => {
    const result = diffAccess({ from: [lab], to: [lab, person("Mary Reed")], own: [you], crossSpace: false });
    expect(result).toMatchObject({ changes: true, crossSpace: false, gains: [{ label: "Mary Reed" }], loses: [] });
    expect(result.keeps).toEqual([{ label: "You" }, { label: "Everyone in the lab" }]);
  });

  it("swaps one project team for another and keeps the lab", () => {
    const result = diffAccess({ from: [team("Tutor Match", 5), lab], to: [team("Bike Share", 7), lab], own: [you], crossSpace: true });
    expect(result.changes).toBe(true);
    expect(result.crossSpace).toBe(true);
    expect(result.gains).toEqual([{ label: "Bike Share project team", count: 7 }]);
    expect(result.loses).toEqual([{ label: "Tutor Match project team", count: 5 }]);
    expect(result.keeps).toEqual([{ label: "You" }, { label: "Everyone in the lab" }]);
  });

  it("loses the whole space when the destination folder limits access", () => {
    const result = diffAccess({ from: [team("Tutor Match", 5), lab], to: [person("Mary Reed")], own: [you], crossSpace: false });
    expect(result.loses.map((a) => a.label)).toEqual(["Tutor Match project team", "Everyone in the lab"]);
    expect(result.gains.map((a) => a.label)).toEqual(["Mary Reed"]);
  });

  it("never gains or loses the item's owner or direct shares", () => {
    const result = diffAccess({
      from: [team("Tutor Match", 5)],
      to: [lab],
      own: [you, person("Mary Reed")],
      crossSpace: true,
    });
    expect(result.keeps.map((a) => a.label)).toEqual(["You", "Mary Reed"]);
    const sharedWithTarget = diffAccess({ from: [team("A", 2)], to: [person("Mary Reed")], own: [person("Mary Reed")], crossSpace: false });
    expect(sharedWithTarget.gains).toEqual([]);
    expect(sharedWithTarget.loses).toEqual([{ label: "A project team", count: 2 }]);
  });

  it("omits a count that is not known", () => {
    expect(diffAccess({ from: [], to: [lab], own: [], crossSpace: true }).gains).toEqual([{ label: "Everyone in the lab" }]);
  });
});

describe("mergeChanges", () => {
  it("combines a selection into one preview with each audience once", () => {
    const a = diffAccess({ from: [team("A", 3)], to: [lab], own: [you], crossSpace: true });
    const b = diffAccess({ from: [team("A", 3)], to: [lab], own: [you], crossSpace: true });
    const merged = mergeChanges([a, b]);
    expect(merged.loses).toEqual([{ label: "A project team", count: 3 }]);
    expect(merged.gains).toEqual([{ label: "Everyone in the lab" }]);
    expect(merged.keeps).toEqual([{ label: "You" }]);
  });

  it("does not say an audience is kept when another item loses it", () => {
    const loses = diffAccess({ from: [lab], to: [], own: [], crossSpace: false });
    const keeps = diffAccess({ from: [], to: [], own: [lab], crossSpace: false });
    const merged = mergeChanges([loses, keeps]);
    expect(merged.loses).toEqual([{ label: "Everyone in the lab" }]);
    expect(merged.keeps).toEqual([]);
  });

  it("reports no change when no item changes", () => {
    expect(mergeChanges([NO_ACCESS_CHANGE, NO_ACCESS_CHANGE]).changes).toBe(false);
  });
});

describe("accessChangeLine", () => {
  it("names the space change or only the access change", () => {
    expect(accessChangeLine({ crossSpace: true })).toBe("It's moving to another space, so who can see it will change.");
    expect(accessChangeLine({ crossSpace: false })).toBe("Who can see it will change.");
  });
});
