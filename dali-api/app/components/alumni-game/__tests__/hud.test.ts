import { describe, expect, it } from "vitest";
import { HUD_MAX, hudScale } from "../hud";

describe("hudScale", () => {
  it("keeps laptop sizes as they are and never shrinks the buttons", () => {
    expect(hudScale(1440, 900)).toBe(1);
    expect(hudScale(1280, 720)).toBe(1);
  });

  it("grows with the window on big screens, by whichever side is tighter", () => {
    expect(hudScale(2560, 1600)).toBe(1.8);
    expect(hudScale(2880, 1000)).toBe(1.1);
  });

  it("caps the growth on very large screens", () => {
    expect(hudScale(7680, 4320)).toBe(HUD_MAX);
  });
});
