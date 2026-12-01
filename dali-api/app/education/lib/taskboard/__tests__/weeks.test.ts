import { describe, expect, it } from "vitest";
import { ymdFromDate } from "../weeks";

describe("ymdFromDate", () => {
  it("formats a date in the given zone, not UTC", () => {
    const lateSaturdayNy = new Date("2026-11-08T03:30:00Z");
    expect(ymdFromDate(lateSaturdayNy, "America/New_York")).toBe("2026-11-07");
    expect(ymdFromDate(lateSaturdayNy, "UTC")).toBe("2026-11-08");
  });
});
