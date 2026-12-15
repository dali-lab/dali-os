import { afterEach, describe, expect, it, vi } from "vitest";
import { modifiedLabel } from "../browser-items";

describe("modifiedLabel", () => {
  afterEach(() => vi.useRealTimers());

  it("shows nothing for the epoch instead of Jan 1, 1970", () => {
    expect(modifiedLabel(new Date(0))).toBe("");
    expect(modifiedLabel(new Date(0).toISOString())).toBe("");
  });

  it("shows a relative time for a real date, as a Date or a string", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));
    expect(modifiedLabel(new Date("2026-12-08T09:00:00Z"))).toBe("3 hours ago");
    expect(modifiedLabel("2026-12-08T09:00:00Z")).toBe("3 hours ago");
  });
});
