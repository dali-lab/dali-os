import { describe, expect, it } from "vitest";
import { contrast, over, token, type Mode } from "./lib/contrast";

const MODES: Mode[] = ["light", "dark"];

describe.each(MODES)("the member card's hover colors in %s", (mode) => {
  const card = token("os-id-card", mode);
  const chip = over(token("os-id-chip", mode), 0.8, card);

  it("stand apart from the resting color and from the card", () => {
    expect(contrast(token("os-id-chip-hover", mode), chip)).toBeGreaterThanOrEqual(1.2);
    expect(contrast(token("os-id-chip-hover", mode), card)).toBeGreaterThanOrEqual(1.2);
    expect(contrast(token("os-id-cta-hover", mode), token("os-id-cta", mode))).toBeGreaterThanOrEqual(1.2);
    expect(contrast(token("os-id-cta-hover", mode), card)).toBeGreaterThanOrEqual(1.2);
  });

  it("keep their labels readable", () => {
    expect(contrast(token("os-id-chip-ink", mode), token("os-id-chip-hover", mode))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token("os-id-chip", mode), token("os-id-cta-hover", mode))).toBeGreaterThanOrEqual(4.5);
  });
});
