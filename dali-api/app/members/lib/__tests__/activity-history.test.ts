import { describe, expect, it } from "vitest";
import { groupHistory, NO_TERM, termForDate, type HistoryTerm } from "../activity-history";

const TERMS: HistoryTerm[] = [
  { code: "25F", sortKey: 20254, startDate: "2025-09-15T00:00:00Z", endDate: "2025-11-30T00:00:00Z" },
  { code: "26W", sortKey: 20261, startDate: "2026-01-05T00:00:00Z", endDate: "2026-03-15T00:00:00Z" },
  { code: "26S", sortKey: 20262, startDate: "2026-03-30T00:00:00Z", endDate: "2026-06-05T00:00:00Z" },
];
const ev = (key: string, date: string | null, termCode?: string) => ({
  key,
  date,
  termCode,
  verb: "Took",
  title: key,
  meta: "Workshop",
  strong: false,
});

describe("termForDate", () => {
  it("finds the term a date falls in, or the last one that started before it", () => {
    expect(termForDate("2026-02-18T00:00:00Z", TERMS)?.code).toBe("26W");
    expect(termForDate("2026-03-20T00:00:00Z", TERMS)?.code).toBe("26W");
    expect(termForDate("2025-01-01T00:00:00Z", TERMS)).toBeNull();
  });
});

describe("groupHistory", () => {
  it("groups by term newest first, newest dated events first and undated last", () => {
    const groups = groupHistory(
      [ev("a", "2026-04-08T00:00:00Z"), ev("b", null, "26S"), ev("c", "2026-05-02T00:00:00Z"), ev("d", "2025-10-14T00:00:00Z")],
      TERMS,
    );
    expect(groups.map((g) => [g.termCode, g.events.map((e) => e.key)])).toEqual([
      ["26S", ["c", "a", "b"]],
      ["25F", ["d"]],
    ]);
  });

  it("trusts an event's own term over its date, and keeps events with no term last", () => {
    const groups = groupHistory([ev("old", "2019-04-08T00:00:00Z"), ev("x", "2026-04-08T00:00:00Z", "26W"), ev("y", null)], TERMS);
    expect(groups.map((g) => [g.termCode, g.events.map((e) => e.key)])).toEqual([
      ["26W", ["x"]],
      [NO_TERM, ["old", "y"]],
    ]);
    expect(groups[0].events[0]).not.toHaveProperty("termCode");
  });
});
