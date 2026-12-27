import { describe, expect, it } from "vitest";
import { osRoleChipClass } from "../DomainChips";

describe("osRoleChipClass", () => {
  it("gives the Game Dev domain the blue chip under its display name, legacy name and code", () => {
    const blue = osRoleChipClass("Game Dev");
    expect(blue).toContain("--os-role-blue-fill");
    expect(osRoleChipClass("Game Development")).toBe(blue);
    expect(osRoleChipClass("GameDev")).toBe(blue);
  });
});
