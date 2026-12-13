import { describe, expect, it } from "vitest";
import { HOUR_PX, SNAP_HOURS } from "../event-block";
import {
  GRID_MAX_HOUR,
  GRID_MIN_DURATION,
  GRID_MIN_HOUR,
  clampHour,
  clampMoveStart,
  hourFromOffsetY,
  resizeEndEdge,
  resizeStartEdge,
  snapHour,
} from "../week-grid-math";

describe("week grid bounds", () => {
  it("spans the whole day with a one snap step minimum", () => {
    expect(GRID_MIN_HOUR).toBe(0);
    expect(GRID_MAX_HOUR).toBe(24);
    expect(GRID_MIN_DURATION).toBe(SNAP_HOURS);
  });
});

describe("snapHour", () => {
  it("rounds to the nearest snap step", () => {
    expect(snapHour(9.1)).toBeCloseTo(9);
    expect(snapHour(9.2)).toBeCloseTo(9.25);
    expect(snapHour(9.37)).toBeCloseTo(9.25);
    expect(snapHour(9.4)).toBeCloseTo(9.5);
  });

  it("leaves exact steps alone", () => {
    expect(snapHour(0)).toBe(0);
    expect(snapHour(13.75)).toBe(13.75);
  });
});

describe("clampHour", () => {
  it("clamps to the day start and end", () => {
    expect(clampHour(-3)).toBe(0);
    expect(clampHour(30)).toBe(24);
    expect(clampHour(0)).toBe(0);
    expect(clampHour(24)).toBe(24);
    expect(clampHour(12.5)).toBe(12.5);
  });
});

describe("hourFromOffsetY", () => {
  it("snaps and clamps the pointer offset", () => {
    expect(hourFromOffsetY(0)).toBe(0);
    expect(hourFromOffsetY(9 * HOUR_PX)).toBe(9);
    expect(hourFromOffsetY(9.1 * HOUR_PX)).toBeCloseTo(9);
    expect(hourFromOffsetY(9.2 * HOUR_PX)).toBeCloseTo(9.25);
    expect(hourFromOffsetY(-50)).toBe(0);
    expect(hourFromOffsetY(100 * HOUR_PX)).toBe(24);
  });
});

describe("clampMoveStart", () => {
  it("keeps the whole block inside the day", () => {
    expect(clampMoveStart(-2, 1)).toBe(0);
    expect(clampMoveStart(23.5, 1)).toBe(23);
    expect(clampMoveStart(10, 2)).toBe(10);
  });

  it("pins a day-long block to the start", () => {
    expect(clampMoveStart(5, 24)).toBe(0);
  });
});

describe("resizeStartEdge", () => {
  it("moves the start and keeps the end fixed", () => {
    expect(resizeStartEdge(9, 11)).toEqual({ start: 9, end: 11 });
  });

  it("never drops below one snap step of height", () => {
    expect(resizeStartEdge(11, 11)).toEqual({ start: 11 - SNAP_HOURS, end: 11 });
    expect(resizeStartEdge(15, 11)).toEqual({ start: 11 - SNAP_HOURS, end: 11 });
  });

  it("stops at the day start", () => {
    expect(resizeStartEdge(-4, 11)).toEqual({ start: 0, end: 11 });
    expect(resizeStartEdge(0, SNAP_HOURS)).toEqual({ start: 0, end: SNAP_HOURS });
  });
});

describe("resizeEndEdge", () => {
  it("moves the end and keeps the start fixed", () => {
    expect(resizeEndEdge(12, 9)).toEqual({ start: 9, end: 12 });
  });

  it("never drops below one snap step of height", () => {
    expect(resizeEndEdge(9, 9)).toEqual({ start: 9, end: 9 + SNAP_HOURS });
    expect(resizeEndEdge(4, 9)).toEqual({ start: 9, end: 9 + SNAP_HOURS });
  });

  it("stops at the day end", () => {
    expect(resizeEndEdge(30, 9)).toEqual({ start: 9, end: 24 });
    expect(resizeEndEdge(24, 23.75)).toEqual({ start: 23.75, end: 24 });
  });
});
