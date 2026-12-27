import { describe, expect, it } from "vitest";
import { bakerScene, darknessInHanover, isNightInHanover } from "../scene";

describe("isNightInHanover", () => {
  it.each([
    ["2026-11-11T21:10:00Z", false], // 4:10 PM EST, before dusk
    ["2026-11-11T23:30:00Z", true], // 6:30 PM EST
    ["2026-07-01T00:30:00Z", false], // 8:30 PM EDT, a summer evening past midnight UTC
    ["2026-07-01T02:00:00Z", true], // 10 PM EDT
    ["2026-01-15T11:00:00Z", true], // 6 AM EST, before dawn
    ["2026-01-15T13:00:00Z", false], // 8 AM EST
  ])("%s is night: %s", (iso, night) => {
    expect(isNightInHanover(new Date(iso))).toBe(night);
  });
});

describe("darknessInHanover", () => {
  const at = (iso: string) => darknessInHanover(new Date(iso));

  it("is 0 in full daylight and 1 in full night, on both sides of midnight UTC", () => {
    expect(at("2026-11-11T17:00:00Z")).toBe(0);
    expect(at("2026-07-01T00:30:00Z")).toBe(0);
    expect(at("2026-11-12T01:00:00Z")).toBe(1);
    expect(at("2026-11-12T08:00:00Z")).toBe(1);
  });

  const series = (from: string) =>
    Array.from({ length: 37 }, (_, i) => new Date(Date.parse(from) + i * 5 * 60_000));

  it.each([
    ["dusk", "2026-11-11T20:30:00Z", 1],
    ["dawn", "2026-11-11T10:00:00Z", -1],
  ] as const)("fades gradually through %s", (_name, from, direction) => {
    const values = series(from).map(darknessInHanover);
    const steps = values.slice(1).map((v, i) => (v - values[i]!) * direction);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps)).toBeLessThanOrEqual(0.11);
    expect(Math.min(...values)).toBe(0);
    expect(Math.max(...values)).toBe(1);
  });

  it("reads as night from the same moment isNightInHanover does", () => {
    for (const date of series("2026-11-11T20:30:00Z")) {
      expect(darknessInHanover(date) >= 0.3).toBe(isNightInHanover(date));
    }
  });
});

describe("bakerScene", () => {
  it("reads Hanover's wall clock, not the viewer's", () => {
    expect(bakerScene(new Date("2026-11-11T21:10:00Z"))).toEqual({
      night: false,
      hour: 16,
      minute: 10,
      label: "Wednesday 4:10 PM",
    });
  });

  it("labels midnight as 12 AM and hour 0", () => {
    const scene = bakerScene(new Date("2026-11-12T05:00:00Z"));
    expect(scene).toMatchObject({ hour: 0, minute: 0, label: "Thursday 12:00 AM", night: true });
  });
});
