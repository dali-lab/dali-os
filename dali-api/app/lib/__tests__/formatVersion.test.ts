import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatVersionLabel, formatVersionMeta } from "../formatVersion";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("version labels", () => {
  const version = {
    name: "Engineering Rubric",
    versionNumber: 2,
    createdAt: "2026-10-01T16:00:00Z",
    createdBy: { firstName: "Sophie", lastName: "Park" },
  };

  it("writes the date the way every list does", () => {
    expect(formatVersionMeta(version)).toBe("Oct 1 · Sophie P.");
    expect(formatVersionLabel(version)).toBe("Engineering Rubric (v2) · Oct 1 · Sophie P.");
  });

  it("counts the day in Eastern time", () => {
    expect(formatVersionMeta({ ...version, createdAt: "2026-10-02T02:00:00Z" })).toBe("Oct 1 · Sophie P.");
  });

  it("leaves out a date that isn't one", () => {
    expect(formatVersionMeta({ ...version, createdAt: "soon" })).toBe("Sophie P.");
    expect(formatVersionMeta({ name: "Rubric" })).toBeNull();
  });
});
