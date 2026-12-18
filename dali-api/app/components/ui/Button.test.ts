import { describe, expect, it } from "vitest";
import { buttonClasses } from "./Button";
import { filterPillClass } from "./floating/styles";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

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

describe("buttons carry no hairline outline", () => {
  const border = /(^|\s)border(-[a-z0-9/[\]-]+)?(\s|$)/;

  it("draws the secondary variant as a fill, not an outline", () => {
    const cls = buttonClasses("secondary", "sm");
    expect(cls).not.toMatch(border);
    expect(cls).toContain("bg-muted");
  });

  it("draws the toolbar filter pill on the button wash, not an outline", () => {
    const cls = filterPillClass();
    expect(cls).not.toMatch(border);
    expect(cls).toContain("bg-os-btn");
    expect(cls).toContain("hover:bg-os-btn-hover");
  });

  it("gives the shell's secondary, add and toggle buttons no border rule", () => {
    const css = readFileSync(resolve(__dirname, "../../app.css"), "utf8");
    for (const selector of [".os-shell .dali-btn--secondary", ".os-add-btn", ".os-edit-btn"]) {
      const start = css.indexOf(`${selector} {`);
      expect(start, selector).toBeGreaterThan(-1);
      expect(css.slice(start, css.indexOf("\n}", start)), selector).not.toMatch(/border(-color)?:/);
    }
  });
});
