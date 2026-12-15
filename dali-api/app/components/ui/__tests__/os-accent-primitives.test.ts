import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const src = (f: string) => readFileSync(resolve(__dirname, "..", f), "utf8");

// These primitives have no .os-shell CSS override (unlike Button, Checkbox,
// Radio and Toggle), so whatever colour they name is what every page shows.
describe("field and control primitives", () => {
  it.each(["DateField.tsx", "TimeField.tsx", "SearchInput.tsx", "IconButton.tsx"])(
    "%s uses no brand coral or teal",
    (file) => {
      expect(src(file)).not.toMatch(/accent-(coral|teal)/);
    },
  );

  it.each(["DateField.tsx", "SearchInput.tsx", "IconButton.tsx", "ToggleChip.tsx", "CodeInput.tsx"])(
    "%s draws focus with the focus-ring token",
    (file) => {
      const code = src(file);
      expect(code).toContain("ring-os-focus");
      expect(code).not.toMatch(/focus(?:-visible|-within)?:ring-os-accent/);
    },
  );

  it("fills a selected date with the accent and labels it with the on-accent ink", () => {
    expect(src("DateField.tsx")).toContain("bg-os-accent text-os-on-accent");
    expect(src("DateField.tsx")).not.toMatch(/bg-os-accent text-(white|os-bg)/);
  });
});
