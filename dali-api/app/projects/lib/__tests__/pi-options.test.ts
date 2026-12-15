import { describe, it, expect } from "vitest";
import { piSelectOptions } from "../pi-options";

const core = [
  { userId: "u-ada", name: "Ada Lovelace" },
  { userId: "u-grace", name: "Grace Hopper" },
];

describe("piSelectOptions", () => {
  it("leads with No PI, then the Core members", () => {
    expect(piSelectOptions(null, core)).toEqual([
      { value: "", label: "No PI" },
      { value: "u-ada", label: "Ada Lovelace" },
      { value: "u-grace", label: "Grace Hopper" },
    ]);
  });

  it("does not repeat a PI who is on the Core list", () => {
    expect(piSelectOptions(core[1], core)).toHaveLength(3);
  });

  it("keeps a PI who is no longer Core so the current value still shows", () => {
    expect(piSelectOptions({ userId: "u-alan", name: "Alan Turing" }, core)[1]).toEqual({
      value: "u-alan",
      label: "Alan Turing",
    });
  });
});
