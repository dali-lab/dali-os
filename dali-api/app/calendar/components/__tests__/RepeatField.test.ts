import { describe, expect, it } from "vitest";
import rrulePkg from "rrule";
import {
  MAX_REPEAT_COUNT,
  NO_REPEAT,
  endAfterFreqChange,
  repeatSpecToRRule,
  weekdayOf,
  type RepeatSpec,
} from "../RepeatField";

const { rrulestr } = rrulePkg as unknown as { rrulestr: typeof import("rrule").rrulestr };

const spec = (over: Partial<RepeatSpec>): RepeatSpec => ({ ...NO_REPEAT, ...over });

// The rule only means anything if the same expander the app uses
// (app/lib/meeting-occurrences.ts) reads it back the way the UI promised.
function occurrences(rule: string, dtstart: Date, limit = 40) {
  const parsed = rrulestr(
    `DTSTART:${dtstart.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z\nRRULE:${rule}`,
  );
  return parsed.all((_, i) => i < limit);
}

describe("repeatSpecToRRule", () => {
  it("emits nothing when it does not repeat", () => {
    expect(repeatSpecToRRule(NO_REPEAT)).toBeNull();
  });

  it("omits INTERVAL at the default of 1", () => {
    expect(repeatSpecToRRule(spec({ freq: "weekly" }))).toBe("FREQ=WEEKLY");
  });

  it("carries interval, selected weekdays, and a count", () => {
    const rule = repeatSpecToRRule(
      spec({ freq: "weekly", interval: 2, byDay: [1, 3, 4], end: { type: "after", count: 6 } }),
    );
    expect(rule).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,TH;COUNT=6");
  });

  it("sorts and de-duplicates the weekday selection", () => {
    const rule = repeatSpecToRRule(spec({ freq: "weekly", byDay: [4, 1, 4, 3] }));
    expect(rule).toBe("FREQ=WEEKLY;BYDAY=MO,WE,TH");
  });

  it("drops BYDAY when no day is picked, so the start's weekday wins", () => {
    expect(repeatSpecToRRule(spec({ freq: "weekly", byDay: [] }))).toBe("FREQ=WEEKLY");
  });

  it("only emits weekly BYDAY for weekly", () => {
    expect(repeatSpecToRRule(spec({ freq: "monthly", byDay: [1] }))).toBe("FREQ=MONTHLY");
  });

  it("supports a yearly frequency", () => {
    expect(repeatSpecToRRule(spec({ freq: "yearly" }))).toBe("FREQ=YEARLY");
    expect(repeatSpecToRRule(spec({ freq: "yearly", interval: 2 }))).toBe(
      "FREQ=YEARLY;INTERVAL=2",
    );
  });

  it("monthly-on-day stays a plain FREQ=MONTHLY", () => {
    // 2026-09-14 is a Monday; onDay must not emit BYDAY.
    expect(
      repeatSpecToRRule(spec({ freq: "monthly", monthlyMode: "onDay" }), "2026-09-14"),
    ).toBe("FREQ=MONTHLY");
  });

  it("monthly-on-weekday emits the ordinal weekday from the anchor", () => {
    // 2026-09-14 = the second Monday of September.
    expect(
      repeatSpecToRRule(spec({ freq: "monthly", monthlyMode: "onWeekday" }), "2026-09-14"),
    ).toBe("FREQ=MONTHLY;BYDAY=2MO");
  });

  it("monthly-on-weekday collapses a 5th occurrence to last", () => {
    // 2026-09-29 = the fifth Tuesday → BYDAY=-1TU.
    expect(
      repeatSpecToRRule(spec({ freq: "monthly", monthlyMode: "onWeekday" }), "2026-09-29"),
    ).toBe("FREQ=MONTHLY;BYDAY=-1TU");
  });

  it("monthly-on-weekday without an anchor falls back to plain monthly", () => {
    expect(repeatSpecToRRule(spec({ freq: "monthly", monthlyMode: "onWeekday" }))).toBe(
      "FREQ=MONTHLY",
    );
  });

  it("caps the occurrence count", () => {
    const rule = repeatSpecToRRule(spec({ freq: "daily", end: { type: "after", count: 999 } }));
    expect(rule).toBe(`FREQ=DAILY;COUNT=${MAX_REPEAT_COUNT}`);
  });

  it("ignores an empty end date rather than emitting a broken UNTIL", () => {
    expect(repeatSpecToRRule(spec({ freq: "daily", end: { type: "on", date: "" } }))).toBe(
      "FREQ=DAILY",
    );
  });

  it("expands to exactly the days the chips selected", () => {
    // Mon 2026-09-07, 15:00Z — Mon/Wed/Thu, 6 times.
    const rule = repeatSpecToRRule(
      spec({ freq: "weekly", byDay: [1, 3, 4], end: { type: "after", count: 6 } }),
    )!;
    const days = occurrences(rule, new Date("2026-09-07T15:00:00Z")).map((d) =>
      d.toISOString().slice(0, 10),
    );
    expect(days).toEqual([
      "2026-09-07", "2026-09-09", "2026-09-10",
      "2026-09-14", "2026-09-16", "2026-09-17",
    ]);
  });

  it("skips a week when the interval is 2", () => {
    const rule = repeatSpecToRRule(
      spec({ freq: "weekly", interval: 2, byDay: [1], end: { type: "after", count: 3 } }),
    )!;
    const days = occurrences(rule, new Date("2026-09-07T15:00:00Z")).map((d) =>
      d.toISOString().slice(0, 10),
    );
    expect(days).toEqual(["2026-09-07", "2026-09-21", "2026-10-05"]);
  });

  // UNTIL is an instant while the picker offers a DAY, so the cutoff is the
  // close of that day IN THE VIEWER'S ZONE. Asserted as the stamp rather than
  // as expanded dates, which would move with the test runner's timezone.
  it("ends at the close of the chosen local day", () => {
    const rule = repeatSpecToRRule(
      spec({ freq: "daily", end: { type: "on", date: "2026-09-10" } }),
    )!;
    const until = /UNTIL=(\d{8}T\d{6}Z)/.exec(rule)?.[1];
    const expected = `${new Date("2026-09-10T23:59:59")
      .toISOString()
      .replace(/[-:]/g, "")
      .slice(0, 15)}Z`;
    expect(until).toBe(expected);
  });

  it("stops once the end date passes", () => {
    const rule = repeatSpecToRRule(
      spec({ freq: "daily", end: { type: "on", date: "2026-09-10" } }),
    )!;
    // Anchored to a LOCAL wall clock, the way every caller anchors it: the
    // cutoff is a local end-of-day, so a UTC-pinned anchor would keep 4 or 3
    // occurrences depending on the runner's offset.
    const days = occurrences(rule, new Date("2026-09-07T09:00:00"));
    expect(days).toHaveLength(4); // the 7th through the 10th
  });
});

describe("weekdayOf", () => {
  it("reads the weekday off a local date or datetime string", () => {
    expect(weekdayOf("2026-09-07")).toBe(1); // Monday
    expect(weekdayOf("2026-09-13T23:30")).toBe(0); // Sunday
  });

  it("returns null for anything unparseable", () => {
    expect(weekdayOf("")).toBeNull();
    expect(weekdayOf(undefined)).toBeNull();
  });
});

describe("End of term", () => {
  const terms = [
    { code: "26F", startDate: "2026-09-23", endDate: "2026-11-25" },
    { code: "27W", startDate: "2027-01-04", endDate: "2027-03-10" },
  ];
  const termEnd = { type: "term" as const, code: "26F", date: "2026-11-25" };

  it("builds the same UNTIL as On a date", () => {
    const viaTerm = repeatSpecToRRule(spec({ freq: "weekly", end: termEnd }));
    const viaDate = repeatSpecToRRule(spec({ freq: "weekly", end: { type: "on", date: "2026-11-25" } }));
    expect(viaTerm).toBe(viaDate);
    expect(viaTerm).toMatch(/^FREQ=WEEKLY;UNTIL=\d{8}T\d{6}Z$/);
  });

  it("stops the series on the term's last day when read back", () => {
    const rule = repeatSpecToRRule(spec({ freq: "weekly", byDay: [4], end: termEnd }))!;
    const all = occurrences(rule, new Date("2026-09-24T15:00:00Z"));
    expect(all.at(-1)!.toISOString().slice(0, 10)).toBe("2026-11-19");
  });

  it.each(["daily", "weekly", "monthly"] as const)("is the default when switching from Does not repeat to %s", (freq) => {
    expect(endAfterFreqChange(NO_REPEAT, freq, terms, "2026-10-01")).toEqual(termEnd);
  });

  it("does not default for Yearly", () => {
    expect(endAfterFreqChange(NO_REPEAT, "yearly", terms, "2026-10-01")).toEqual({ type: "never" });
  });

  it("uses the next term when the start falls in a break", () => {
    expect(endAfterFreqChange(NO_REPEAT, "weekly", terms, "2026-12-03")).toEqual({
      type: "term",
      code: "27W",
      date: "2027-03-10",
    });
  });

  it("falls back to Never when no term covers or follows the start", () => {
    expect(endAfterFreqChange(NO_REPEAT, "weekly", terms, "2027-06-01")).toEqual({ type: "never" });
    expect(endAfterFreqChange(NO_REPEAT, "weekly", undefined, "2026-10-01")).toEqual({ type: "never" });
    expect(endAfterFreqChange(NO_REPEAT, "weekly", terms, undefined)).toEqual({ type: "never" });
  });

  it("leaves an existing series' end alone when its frequency changes", () => {
    const on = { type: "on" as const, date: "2026-12-20" };
    expect(endAfterFreqChange(spec({ freq: "weekly", end: on }), "daily", terms, "2026-10-01")).toEqual(on);
    expect(endAfterFreqChange(spec({ freq: "weekly", end: { type: "after", count: 5 } }), "monthly", terms, "2026-10-01")).toEqual({
      type: "after",
      count: 5,
    });
    expect(endAfterFreqChange(spec({ freq: "weekly" }), "daily", terms, "2026-10-01")).toEqual({ type: "never" });
  });

  it("drops the term end when switching to Yearly", () => {
    expect(endAfterFreqChange(spec({ freq: "weekly", end: termEnd }), "yearly", terms, "2026-10-01")).toEqual({
      type: "never",
    });
  });
});

describe("the last day of a repeat in the profile zone", () => {
  const until = (date: string) =>
    repeatSpecToRRule(spec({ freq: "daily", end: { type: "on", date } }), undefined, "America/New_York");

  it("ends with that day in that zone, whatever zone the device is in", () => {
    expect(until("2026-12-16")).toBe("FREQ=DAILY;UNTIL=20261217T045959Z");
    expect(until("2026-03-07")).toBe("FREQ=DAILY;UNTIL=20260308T045959Z");
    expect(until("2026-03-08")).toBe("FREQ=DAILY;UNTIL=20260309T035959Z");
    expect(until("2026-11-01")).toBe("FREQ=DAILY;UNTIL=20261102T045959Z");
  });
});
