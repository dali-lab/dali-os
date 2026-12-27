import { describe, expect, it } from "vitest";
import { needsRegrade } from "../regrade";

describe("needsRegrade", () => {
  it("is true only when the latest turn-in came after the grade", () => {
    expect(needsRegrade({ submittedAt: "2026-10-02T00:00:00Z", gradedAt: "2026-10-01T00:00:00Z" })).toBe(true);
    expect(needsRegrade({ submittedAt: "2026-10-01T00:00:00Z", gradedAt: "2026-10-02T00:00:00Z" })).toBe(false);
    expect(needsRegrade({ submittedAt: "2026-10-01T00:00:00Z", gradedAt: null })).toBe(false);
    expect(needsRegrade({ submittedAt: null, gradedAt: "2026-10-01T00:00:00Z" })).toBe(false);
    expect(needsRegrade(null)).toBe(false);
  });
});
