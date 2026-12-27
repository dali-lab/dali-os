import { describe, expect, it } from "vitest";
import { buttonClasses } from "./Button";

describe("buttonClasses", () => {
  it("names the variant and nothing else at the default size", () => {
    expect(buttonClasses("secondary")).toBe("dali-btn dali-btn--secondary");
  });

  it("marks the small size", () => {
    expect(buttonClasses("primary", "sm").split(" ")).toContain("dali-btn--sm");
  });

  it("marks a danger tone without changing the variant", () => {
    const cls = buttonClasses("secondary", "sm", undefined, false, "danger").split(" ");
    expect(cls).toEqual(expect.arrayContaining(["dali-btn--secondary", "dali-btn--danger"]));
    expect(buttonClasses("secondary")).not.toContain("danger");
  });

  it("puts a caller's classes last", () => {
    expect(buttonClasses("ghost", "md", "ml-auto")).toMatch(/ ml-auto$/);
  });
});
