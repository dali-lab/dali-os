import { describe, expect, it } from "vitest";
import { buttonClasses } from "../Button";

describe("buttonClasses", () => {
  it("adds the solid marker only when asked, so the pastel primary stays the default", () => {
    expect(buttonClasses("primary", "md")).not.toContain("dali-btn--solid");
    expect(buttonClasses("primary", "md", undefined, true)).toContain("dali-btn--solid");
  });
});
