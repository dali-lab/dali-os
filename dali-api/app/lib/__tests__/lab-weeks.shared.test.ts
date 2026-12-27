import { describe, expect, it } from "vitest";
import { DAY_MS, easternToday, labWeekNumber, labWeekOf, labWeeks } from "~/lib/lab-weeks.shared";

const d = (y: number, m: number, day: number) => Date.UTC(y, m - 1, day);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const fall26 = { startMs: d(2026, 9, 14), endMs: d(2026, 11, 25) };
const winter27 = { startMs: d(2027, 1, 5), endMs: d(2027, 3, 16) };
const summer27 = { startMs: d(2027, 6, 24), endMs: d(2027, 9, 1) };

describe("labWeeks", () => {
  it("starts week 1 on a Monday term start and has no week 0", () => {
    const weeks = labWeeks(fall26);
    expect(weeks[0]).toEqual({ week: 1, startMs: d(2026, 9, 14), endMs: d(2026, 9, 20) });
  });

  it("folds the short final stub into week 10", () => {
    const weeks = labWeeks(fall26);
    expect(weeks).toHaveLength(10);
    expect(weeks[9]).toEqual({ week: 10, startMs: d(2026, 11, 16), endMs: d(2026, 11, 25) });
  });

  it("keeps a final week that is a full seven days", () => {
    const weeks = labWeeks({ startMs: d(2026, 9, 14), endMs: d(2026, 11, 22) });
    expect(weeks[9]).toEqual({ week: 10, startMs: d(2026, 11, 16), endMs: d(2026, 11, 22) });
  });

  it("puts the days before the first Monday in week 0", () => {
    const weeks = labWeeks(winter27);
    expect(weeks[0]).toEqual({ week: 0, startMs: d(2027, 1, 5), endMs: d(2027, 1, 10) });
    expect(weeks[1]).toEqual({ week: 1, startMs: d(2027, 1, 11), endMs: d(2027, 1, 17) });
  });

  it("folds a two-day stub into the last full week of a Tuesday term", () => {
    const weeks = labWeeks(winter27);
    const last = weeks[weeks.length - 1]!;
    expect(last.week).toBe(9);
    expect(iso(last.startMs)).toBe("2027-03-08");
    expect(iso(last.endMs)).toBe("2027-03-16");
  });

  it("anchors a Thursday term on the following Monday", () => {
    const weeks = labWeeks(summer27);
    expect(weeks[0]).toEqual({ week: 0, startMs: d(2027, 6, 24), endMs: d(2027, 6, 27) });
    expect(weeks[1]!.startMs).toBe(d(2027, 6, 28));
    expect(weeks.every((w) => w.week === 0 || new Date(w.startMs).getUTCDay() === 1)).toBe(true);
  });

  it("tiles the term with no gaps or overlaps", () => {
    for (const term of [fall26, winter27, summer27]) {
      const weeks = labWeeks(term);
      expect(weeks[0]!.startMs).toBe(term.startMs);
      expect(weeks[weeks.length - 1]!.endMs).toBe(term.endMs);
      weeks.slice(1).forEach((w, i) => expect(w.startMs).toBe(weeks[i]!.endMs + DAY_MS));
    }
  });

  it("returns nothing for an inverted term", () => {
    expect(labWeeks({ startMs: d(2026, 9, 14), endMs: d(2026, 9, 1) })).toEqual([]);
  });
});

describe("labWeekOf and labWeekNumber", () => {
  it("finds the week holding a day", () => {
    expect(labWeekOf(d(2026, 11, 24), fall26)?.week).toBe(10);
    expect(labWeekOf(d(2027, 1, 8), winter27)?.week).toBe(0);
  });

  it("is null outside the term", () => {
    expect(labWeekOf(d(2026, 11, 26), fall26)).toBeNull();
    expect(labWeekOf(d(2026, 9, 13), fall26)).toBeNull();
  });

  it("numbers days before the first Monday as 0 and continues past the term end", () => {
    expect(labWeekNumber(d(2027, 1, 1), winter27)).toBe(0);
    expect(labWeekNumber(d(2027, 1, 11), winter27)).toBe(1);
    expect(labWeekNumber(d(2026, 11, 25), fall26)).toBe(10);
    expect(labWeekNumber(d(2026, 11, 26), fall26)).toBe(11);
  });
});

describe("easternToday", () => {
  it("reads the Eastern calendar date, not the UTC one", () => {
    expect(iso(easternToday(new Date("2026-09-14T02:00:00Z")))).toBe("2026-09-13");
    expect(iso(easternToday(new Date("2026-09-14T04:30:00Z")))).toBe("2026-09-14");
  });

  it("handles the winter offset", () => {
    expect(iso(easternToday(new Date("2027-01-11T04:59:00Z")))).toBe("2027-01-10");
    expect(iso(easternToday(new Date("2027-01-11T05:00:00Z")))).toBe("2027-01-11");
  });
});
