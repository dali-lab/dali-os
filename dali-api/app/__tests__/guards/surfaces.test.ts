import { describe, expect, it } from "vitest";
import { APP_CSS, contrast, token, type Mode } from "./lib/contrast";

const MODES: Mode[] = ["light", "dark"];

describe.each(MODES)("surfaces in %s", (mode) => {
  const page = token("os-bg", mode);
  const card = token("os-card", mode);

  it("a card stands off the page, and is the lighter of the two", () => {
    expect(contrast(card, page)).toBeGreaterThanOrEqual(mode === "light" ? 1.09 : 1.15);
    expect(card[0]).toBeGreaterThan(page[0]);
  });

  it("the well reads as recessed on the page, a card and a dialog", () => {
    const well = token("os-well", mode);
    for (const ground of ["os-bg", "os-card", "os-raised"]) {
      expect(well[0]).toBeLessThan(token(ground, mode)[0]);
      expect(contrast(token(ground, mode), well)).toBeGreaterThanOrEqual(1.09);
    }
  });

  it("faint and second text are readable on the page and on a card", () => {
    for (const ink of ["os-muted", "os-grey"])
      for (const ground of [page, card]) expect(contrast(token(ink, mode), ground)).toBeGreaterThanOrEqual(4.5);
  });

  it("a field's edge is visible on a card", () => {
    expect(contrast(token("os-field-edge", mode), card)).toBeGreaterThanOrEqual(3);
  });
});

describe("border colors", () => {
  it("come from classes: no rule outside a layer sets one on every element", () => {
    const outside = APP_CSS.replace(/@layer [a-z]+ \{[\s\S]*?\n\}/g, "");
    expect(outside).not.toMatch(/(?:^|[\s,}])\*(?::[a-z-]+\([^)]*\))?\s*\{[^}]*border-color/);
  });
});
