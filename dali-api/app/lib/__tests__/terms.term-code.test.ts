import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/reference-cache.server", () => ({ cachedTerms: vi.fn() }));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));

import { termCodeForDate, termCodeOnOrAfter, type TermWindow } from "~/lib/terms";

const w = (code: string, start: string, end: string): TermWindow => ({
  id: `t-${code}`,
  code,
  startDate: new Date(`${start}T00:00:00Z`),
  endDate: new Date(`${end}T00:00:00Z`),
});
const windows = [w("26W", "2026-01-05", "2026-03-17"), w("25F", "2025-09-15", "2025-11-26"), w("25X", "2025-06-20", "2025-08-25")];
const at = (iso: string) => new Date(`${iso}T18:00:00Z`);

describe("termCodeOnOrAfter", () => {
  it("is the term a date falls in", () => {
    expect(termCodeOnOrAfter(windows, at("2025-10-01"))).toBe("25F");
  });

  it("gives a date in a break to the next term to start, whatever the input order", () => {
    expect(termCodeOnOrAfter(windows, at("2025-12-10"))).toBe("26W");
    expect(termCodeOnOrAfter(windows, at("2025-09-01"))).toBe("25F");
    expect(termCodeOnOrAfter([...windows].reverse(), at("2025-12-10"))).toBe("26W");
  });

  it("is null after the last seeded term", () => {
    expect(termCodeOnOrAfter(windows, at("2026-05-01"))).toBeNull();
  });

  it("leaves termCodeForDate strict for breaks", () => {
    expect(termCodeForDate(windows, at("2025-12-10"))).toBeNull();
  });
});
