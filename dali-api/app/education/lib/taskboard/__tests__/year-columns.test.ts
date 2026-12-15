import { describe, expect, it } from "vitest";
import { academicYearStartFor, academicYearTerms, buildYearColumns, columnForDay, type YearTerm } from "../year-columns";

const term = (code: string, year: number, season: string, start: string, end: string): YearTerm => ({
  id: code,
  code,
  year,
  season,
  startDate: new Date(`${start}T00:00:00Z`),
  endDate: new Date(`${end}T00:00:00Z`),
});

const F = term("26F", 2026, "F", "2026-09-14", "2026-11-21");
const W = term("27W", 2027, "W", "2027-01-04", "2027-03-13");
const S = term("27S", 2027, "S", "2027-03-29", "2027-06-05");
const X = term("27X", 2027, "X", "2027-06-21", "2027-08-28");

describe("academicYearStartFor", () => {
  it("starts the year in Fall", () => {
    expect(academicYearStartFor({ year: 2026, season: "F" })).toBe(2026);
    expect(academicYearStartFor({ year: 2027, season: "W" })).toBe(2026);
    expect(academicYearStartFor({ year: 2027, season: "X" })).toBe(2026);
  });
});

describe("academicYearTerms", () => {
  it("takes Fall of the start year then Winter, Spring and Summer of the next, in date order", () => {
    const other = term("25F", 2025, "F", "2025-09-15", "2025-11-22");
    const next = term("27F", 2027, "F", "2027-09-13", "2027-11-20");
    expect(academicYearTerms([X, next, W, other, F, S], 2026).map((t) => t.code)).toEqual(["26F", "27W", "27S", "27X"]);
  });
});

describe("buildYearColumns", () => {
  it("puts an Interim column in every gap between terms", () => {
    const cols = buildYearColumns([S, F, X, W]);
    expect(cols.map((c) => [c.kind, c.label, c.startsOn, c.endsOn])).toEqual([
      ["Term", "26F", "2026-09-14", "2026-11-21"],
      ["Interim", "Interim", "2026-11-22", "2027-01-03"],
      ["Term", "27W", "2027-01-04", "2027-03-13"],
      ["Interim", "Interim", "2027-03-14", "2027-03-28"],
      ["Term", "27S", "2027-03-29", "2027-06-05"],
      ["Interim", "Interim", "2027-06-06", "2027-06-20"],
      ["Term", "27X", "2027-06-21", "2027-08-28"],
    ]);
    expect(cols.filter((c) => c.kind === "Interim").every((c) => c.termId === null)).toBe(true);
  });

  it("adds no Interim when terms touch", () => {
    const a = term("a", 2026, "F", "2026-09-01", "2026-09-30");
    const b = term("b", 2027, "W", "2026-10-01", "2026-10-31");
    expect(buildYearColumns([a, b]).map((c) => c.kind)).toEqual(["Term", "Term"]);
  });

  it("is empty with no terms", () => {
    expect(buildYearColumns([])).toEqual([]);
  });
});

describe("columnForDay", () => {
  it("finds the column a date falls in, including interim days", () => {
    const cols = buildYearColumns([F, W]);
    expect(columnForDay(cols, "2026-10-01")?.label).toBe("26F");
    expect(columnForDay(cols, "2026-12-25")?.kind).toBe("Interim");
    expect(columnForDay(cols, "2026-01-01")).toBeNull();
  });
});
