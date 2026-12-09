import { describe, expect, it } from "vitest";
import {
  addDays,
  formatDayLabel,
  formatMonthLabel,
  formatTimeRange,
  formatWeekLabel,
  groupByDay,
  initialFocusDay,
  monthDays,
  nextSessionDefaults,
  shiftMonth,
  timeFromMinutes,
  weekDays,
} from "../session-calendar";

const s = (id: string, day: string, start = "18:30", end: string | null = "20:00", location: string | null = null) => ({
  id,
  day,
  start,
  end,
  location,
});

describe("session calendar helpers", () => {
  it("lays a month out in full Sunday-first weeks", () => {
    const days = monthDays({ year: 2026, month: 1 });
    expect(days).toHaveLength(35);
    expect(days[0]).toBe("2025-12-28");
    expect(days.at(-1)).toBe("2026-01-31");
    expect(monthDays({ year: 2026, month: 2 })).toHaveLength(28);
  });

  it("finds the Sunday-first week and crosses month and year edges", () => {
    expect(weekDays("2026-12-31")).toEqual([
      "2026-12-27",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
  });

  it("formats labels the way the header and dialog show them", () => {
    expect(formatMonthLabel({ year: 2026, month: 1 })).toBe("January 2026");
    expect(formatDayLabel("2026-03-11")).toBe("Wed, Mar 11");
    expect(formatWeekLabel("2026-12-31")).toBe("Dec 27 to Jan 2, 2027");
    expect(formatTimeRange("18:30", "20:00")).toBe("6:30 PM to 8:00 PM");
    expect(formatTimeRange("09:00", null)).toBe("9:00 AM");
  });

  it("clamps times to the same day", () => {
    expect(timeFromMinutes(25 * 60)).toBe("23:59");
    expect(timeFromMinutes(-5)).toBe("00:00");
  });

  it("groups sessions by day in time order", () => {
    const grouped = groupByDay([s("b", "2026-01-07", "19:00"), s("a", "2026-01-07", "09:00"), s("c", "2026-01-08")]);
    expect(grouped.get("2026-01-07")!.map((x) => x.id)).toEqual(["a", "b"]);
    expect(grouped.get("2026-01-08")!.map((x) => x.id)).toEqual(["c"]);
  });

  it("focuses the next upcoming session, else the last one, else today", () => {
    const sessions = [s("a", "2026-01-07"), s("b", "2026-02-04")];
    expect(initialFocusDay(sessions, "2026-01-20")).toBe("2026-02-04");
    expect(initialFocusDay(sessions, "2026-06-01")).toBe("2026-02-04");
    expect(initialFocusDay([], "2026-06-01")).toBe("2026-06-01");
  });

  it("defaults a new session to a week after the last one, at its time and place", () => {
    const sessions = [s("b", "2026-02-04", "17:00", null, "Sudikoff"), s("a", "2026-01-07", "18:30", "20:00", "Baker")];
    expect(nextSessionDefaults(sessions, null, "2026-01-01")).toEqual({
      date: "2026-02-11",
      start: "17:00",
      end: "18:00",
      location: "Sudikoff",
    });
    expect(nextSessionDefaults(sessions, "2026-03-03", "2026-01-01").date).toBe("2026-03-03");
    expect(nextSessionDefaults([], null, "2026-01-01")).toEqual({
      date: "2026-01-01",
      start: "18:00",
      end: "19:00",
      location: "",
    });
  });
});
