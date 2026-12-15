import { describe, it, expect } from "vitest";
import { eventSkin } from "~/calendar/lib/event-block";
import type { EventBlock } from "~/calendar/lib/types";

function block(over: Partial<EventBlock> = {}): EventBlock {
  return { startHour: 9, duration: 1, label: "Standup", className: "bg-accent-coral-light", ...over };
}

describe("eventSkin", () => {
  it("fills an event the viewer isn't a guest on", () => {
    const skin = eventSkin(block());
    expect(skin.outlined).toBe(false);
    expect(skin.className).toBe("bg-accent-coral-light");
    expect(skin.style).toEqual({});
  });

  it("draws an answered invite pastel with its colour on the left strip", () => {
    const skin = eventSkin(block({ bgColor: "#0B8043", unanswered: false }));
    expect(skin.outlined).toBe(false);
    expect(skin.className).toContain("event-pastel");
    const style = skin.style as Record<string, string>;
    expect(style["--event-pastel-edge"]).toBe("#0B8043");
    for (const key of [
      "--event-pastel-bg",
      "--event-pastel-ink",
      "--event-pastel-bg-dark",
      "--event-pastel-ink-dark",
    ]) {
      expect(style[key]).toMatch(/^rgb\(\d+ \d+ \d+\)$/);
    }
    // The wash is lighter than the edge and the ink darker, so the strip
    // stays the strongest colour on the block.
    expect(style["--event-pastel-bg"]).toBe("rgb(216 235 225)");
    expect(style["--event-pastel-ink"]).toBe("rgb(23 73 57)");
  });

  it("keeps a solid fill for a colour it cannot parse", () => {
    const skin = eventSkin(block({ bgColor: "teal", unanswered: false }));
    expect(skin.className).not.toContain("event-pastel");
    expect(skin.style.backgroundColor).toBe("teal");
    expect(skin.style.color).toBe("#ffffff");
  });

  it("moves a hex colour to the border when the invite is unanswered", () => {
    const skin = eventSkin(block({ bgColor: "#0B8043", unanswered: true }));
    expect(skin.outlined).toBe(true);
    expect(skin.style).toEqual({ borderColor: "#0B8043" });
    // No fill and no coloured ink: the body wears the page surface instead.
    expect(skin.className).toContain("bg-transparent");
    expect(skin.className).toContain("text-foreground");
  });

  it("uses the block's border class when it has no hex colour", () => {
    const skin = eventSkin(block({ borderClassName: "border-accent-coral-light", unanswered: true }));
    expect(skin.className).toContain("border-accent-coral-light");
    expect(skin.style).toEqual({});
  });

  it("falls back to the neutral border when a hollow block names no colour", () => {
    expect(eventSkin(block({ unanswered: true })).className).toContain("border-border");
  });
});
