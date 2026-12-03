import { describe, it, expect } from "vitest";
import { isUnfilled, type UnfilledCell } from "../lib/grid-cell";

const cell = (over: Partial<UnfilledCell>): UnfilledCell => ({
  state: "missing",
  vibe: null,
  due: true,
  ...over,
});

describe("isUnfilled", () => {
  it("is true for a past week with no note", () => {
    expect(isUnfilled(cell({ state: "missing", vibe: null }))).toBe(true);
  });

  it("is true for a past week's note that has no rating", () => {
    expect(isUnfilled(cell({ state: "submitted", vibe: null }))).toBe(true);
  });

  it("is false for a note with a rating", () => {
    for (const vibe of ["Good", "Ok", "Bad"] as const) {
      expect(isUnfilled(cell({ state: "submitted", vibe }))).toBe(false);
    }
  });

  it("is false for a future week", () => {
    expect(isUnfilled(cell({ state: "future", vibe: null, due: false }))).toBe(false);
  });

  it("is false for the current week's unrated note until the week ends", () => {
    expect(isUnfilled(cell({ state: "submitted", vibe: null, due: false }))).toBe(false);
  });
});
