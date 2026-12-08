import { describe, expect, it } from "vitest";
import { buttonClasses } from "./Button";

describe("buttonClasses tone", () => {
  it("marks a danger tone without changing the variant", () => {
    const cls = buttonClasses("secondary", "sm", undefined, false, "danger");
    expect(cls).toContain("dali-btn--secondary");
    expect(cls).toContain("dali-btn--danger");
    expect(cls).toContain("text-destructive");
  });

  it("adds nothing without a tone", () => {
    expect(buttonClasses("secondary", "sm")).not.toContain("danger");
  });
});
