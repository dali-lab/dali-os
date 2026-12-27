import { describe, expect, it, vi } from "vitest";
import {
  describeCadence,
  endNoticeFor,
  keepThroughFor,
  planSeriesEnd,
  repeatLine,
  snoozeUntil,
  termEndHint,
  termForStart,
  type TermLite,
} from "../series-end";
import { choiceDetail } from "../end-series-copy";

vi.setSystemTime(new Date("2026-11-15T16:00:00Z"));

const TERMS: TermLite[] = [
  { code: "26X", startDate: "2026-06-22", endDate: "2026-08-28" },
  { code: "26F", startDate: "2026-09-23", endDate: "2026-11-25" },
  { code: "27W", startDate: "2027-01-04", endDate: "2027-03-10" },
];

const THURSDAY_START = new Date("2026-09-24T15:00:00Z");
const WEEKLY_THU = "FREQ=WEEKLY;BYDAY=TH";

describe("termForStart", () => {
  it("picks the term that contains the start", () => {
    expect(termForStart(TERMS, "2026-10-05")?.code).toBe("26F");
  });

  it("counts the first and last day of a term as inside it", () => {
    expect(termForStart(TERMS, "2026-09-23")?.code).toBe("26F");
    expect(termForStart(TERMS, "2026-11-25")?.code).toBe("26F");
  });

  it("rolls a start in a break forward to the next term", () => {
    expect(termForStart(TERMS, "2026-12-08")?.code).toBe("27W");
  });

  it("returns null when no term covers or follows the start", () => {
    expect(termForStart(TERMS, "2027-04-01")).toBeNull();
    expect(termForStart([], "2026-10-05")).toBeNull();
  });

  it("accepts ISO timestamps and Dates for term bounds", () => {
    const terms: TermLite[] = [
      { code: "26F", startDate: "2026-09-23T00:00:00.000Z", endDate: new Date("2026-11-25T00:00:00.000Z") },
    ];
    expect(termForStart(terms, "2026-11-25")?.code).toBe("26F");
  });
});

describe("termEndHint", () => {
  it("counts weekly meetings through the term's last day", () => {
    const hint = termEndHint({ rule: WEEKLY_THU, anchorLocal: "2026-09-24T11:00", term: TERMS[1]! });
    expect(hint).toMatchObject({ count: 9, breakCount: 0, lastYmd: "2026-11-19" });
    expect(hint?.text).toBe("9 meetings, the last on Thu, Nov 19. 26F ends Nov 25.");
  });

  it("counts a meeting on the term's last day", () => {
    const hint = termEndHint({ rule: "FREQ=DAILY", anchorLocal: "2026-11-24T09:00", term: TERMS[1]! });
    expect(hint?.count).toBe(2);
    expect(hint?.lastYmd).toBe("2026-11-25");
  });

  it("says how many meetings fall in the break when the start is before the term", () => {
    const hint = termEndHint({ rule: WEEKLY_THU, anchorLocal: "2026-12-03T11:00", term: TERMS[2]! });
    expect(hint?.breakCount).toBe(5);
    expect(hint?.text).toContain("The first 5 fall in the break.");
    expect(hint?.text).toContain("27W ends Mar 10, 2027.");
  });

  it("uses singular wording for one meeting", () => {
    const hint = termEndHint({ rule: WEEKLY_THU, anchorLocal: "2026-11-19T11:00", term: TERMS[1]! });
    expect(hint?.text).toBe("1 meeting, the last on Thu, Nov 19. 26F ends Nov 25.");
  });

  it("returns null when no meeting lands before the term ends", () => {
    expect(termEndHint({ rule: WEEKLY_THU, anchorLocal: "2026-11-26T11:00", term: TERMS[1]! })).toBeNull();
  });
});

describe("describeCadence and repeatLine", () => {
  it("names the weekday of a weekly series", () => {
    expect(describeCadence(WEEKLY_THU, THURSDAY_START)).toEqual({
      label: "Weekly on Thursday",
      phrase: "every Thursday",
    });
  });

  it("falls back to the start's weekday and lists several days", () => {
    expect(describeCadence("FREQ=WEEKLY", THURSDAY_START).label).toBe("Weekly on Thursday");
    expect(describeCadence("FREQ=WEEKLY;BYDAY=TU,TH", THURSDAY_START).label).toBe("Weekly on Tuesday and Thursday");
  });

  it("handles intervals, daily and monthly", () => {
    expect(describeCadence("FREQ=WEEKLY;INTERVAL=2;BYDAY=TH", THURSDAY_START).label).toBe("Every 2 weeks on Thursday");
    expect(describeCadence("FREQ=DAILY", THURSDAY_START)).toEqual({ label: "Daily", phrase: "every day" });
    expect(describeCadence("FREQ=MONTHLY", THURSDAY_START).phrase).toBe("every month");
  });

  it("shows no end date, the real end date, or the count", () => {
    expect(repeatLine(WEEKLY_THU, THURSDAY_START)).toBe("Weekly on Thursday · no end date");
    expect(repeatLine(`${WEEKLY_THU};UNTIL=20261125T235959Z`, THURSDAY_START)).toBe("Weekly on Thursday · until Nov 25");
    expect(repeatLine(`${WEEKLY_THU};COUNT=8`, THURSDAY_START)).toBe("Weekly on Thursday · 8 meetings");
  });
});

describe("endNoticeFor", () => {
  const base = {
    recurrenceRule: WEEKLY_THU,
    selectedAt: THURSDAY_START,
    snoozedUntil: null,
    terms: TERMS,
    now: new Date("2026-12-08T17:00:00Z"),
    canManage: true,
  };

  it("shows for a manager when an open-ended series outlived its term", () => {
    expect(endNoticeFor(base)).toEqual({
      termCode: "26F",
      termEndLabel: "Nov 25",
      message: "26F ended Nov 25, and this series is still on everyone's calendar every Thursday.",
    });
  });

  it("is hidden from people who cannot manage the meeting", () => {
    expect(endNoticeFor({ ...base, canManage: false })).toBeNull();
  });

  it("is hidden when the rule already has an end", () => {
    expect(endNoticeFor({ ...base, recurrenceRule: `${WEEKLY_THU};UNTIL=20261217T235959Z` })).toBeNull();
    expect(endNoticeFor({ ...base, recurrenceRule: `${WEEKLY_THU};COUNT=20` })).toBeNull();
  });

  it("is hidden while the term is still running", () => {
    expect(endNoticeFor({ ...base, now: new Date("2026-11-25T20:00:00Z") })).toBeNull();
  });

  it("is hidden for a meeting that does not repeat", () => {
    expect(endNoticeFor({ ...base, recurrenceRule: null })).toBeNull();
  });

  it("is hidden until the snooze date, then shows again", () => {
    const snoozedUntil = new Date("2027-03-11T04:59:59Z");
    expect(endNoticeFor({ ...base, snoozedUntil })).toBeNull();
    expect(endNoticeFor({ ...base, snoozedUntil, now: new Date("2027-03-12T12:00:00Z") })).not.toBeNull();
  });

  it("is hidden when no term covers the series start", () => {
    expect(endNoticeFor({ ...base, terms: [] })).toBeNull();
  });
});

describe("snoozeUntil", () => {
  it("runs to the end of the next term that has not ended", () => {
    expect(snoozeUntil(TERMS, new Date("2026-12-08T17:00:00Z")).toISOString()).toBe("2027-03-11T04:59:59.000Z");
  });

  it("runs to the end of the current term when one is running", () => {
    expect(snoozeUntil(TERMS, new Date("2026-10-08T17:00:00Z")).toISOString()).toBe("2026-11-26T04:59:59.000Z");
  });

  it("falls back to four months when no term is left", () => {
    const now = new Date("2027-06-01T00:00:00Z");
    expect(snoozeUntil(TERMS, now).getTime()).toBe(now.getTime() + 120 * 24 * 60 * 60_000);
  });
});

describe("keepThroughFor", () => {
  const input = { termEndYmd: "2026-11-25", todayYmd: "2026-12-08", dateYmd: "2026-12-15" };

  it("ends each choice at the close of its local day", () => {
    expect(keepThroughFor("term", input)?.toISOString()).toBe("2026-11-26T04:59:59.000Z");
    expect(keepThroughFor("today", input)?.toISOString()).toBe("2026-12-09T04:59:59.000Z");
    expect(keepThroughFor("date", input)?.toISOString()).toBe("2026-12-16T04:59:59.000Z");
  });

  it("returns null without a usable date", () => {
    expect(keepThroughFor("date", { ...input, dateYmd: null })).toBeNull();
    expect(keepThroughFor("term", { ...input, termEndYmd: null })).toBeNull();
    expect(keepThroughFor("date", { ...input, dateYmd: "soon" })).toBeNull();
  });
});

describe("planSeriesEnd", () => {
  const keepThrough = keepThroughFor("term", { termEndYmd: "2026-11-25", todayYmd: "2026-12-08", dateYmd: null })!;
  const plan = (locked: Parameters<typeof planSeriesEnd>[0]["locked"], cancelledStarts: Date[] = []) =>
    planSeriesEnd({ rule: WEEKLY_THU, start: THURSDAY_START, cancelledStarts, keepThrough, locked })!;
  const dec3 = new Date("2026-12-03T16:00:00Z");

  it("keeps through the last meeting of the term and removes the next one", () => {
    const result = plan([]);
    expect(result.lastBeforeChoice?.toISOString()).toBe("2026-11-19T16:00:00.000Z");
    expect(result.lastKept).toEqual(result.lastBeforeChoice);
    expect(result.firstRemoved?.toISOString()).toBe("2026-11-26T16:00:00.000Z");
    expect(result.bumpedTo).toBeNull();
  });

  it("moves the end after a later meeting that already has notes", () => {
    const result = plan([{ at: dec3, reason: "notes" }]);
    expect(result.lastBeforeChoice?.toISOString()).toBe("2026-11-19T16:00:00.000Z");
    expect(result.bumpedTo).toEqual(dec3);
    expect(result.bumpReason).toBe("notes");
    expect(result.lastKept).toEqual(dec3);
    expect(result.firstRemoved?.toISOString()).toBe("2026-12-10T16:00:00.000Z");
  });

  it.each(["a recording", "attendance marked"] as const)("also protects a meeting with %s", (reason) => {
    const result = plan([{ at: dec3, reason }]);
    expect(result.bumpReason).toBe(reason);
    expect(result.lastKept).toEqual(dec3);
  });

  it("follows the latest protected meeting when several are past the end", () => {
    const dec10 = new Date("2026-12-10T16:00:00Z");
    const result = plan([
      { at: dec3, reason: "notes" },
      { at: dec10, reason: "attendance marked" },
    ]);
    expect(result.lastKept).toEqual(dec10);
    expect(result.bumpReason).toBe("attendance marked");
  });

  it("ignores protected meetings that are already inside the kept range", () => {
    const result = plan([{ at: new Date("2026-10-01T15:00:00Z"), reason: "notes" }]);
    expect(result.bumpedTo).toBeNull();
    expect(result.firstRemoved?.toISOString()).toBe("2026-11-26T16:00:00.000Z");
  });

  it("does not count cancelled meetings as the last one kept", () => {
    const result = plan([], [new Date("2026-11-19T16:00:00Z")]);
    expect(result.lastBeforeChoice?.toISOString()).toBe("2026-11-12T16:00:00.000Z");
  });

  it("finds nothing to remove when the rule already ends", () => {
    const result = planSeriesEnd({
      rule: `${WEEKLY_THU};UNTIL=20261119T235959Z`,
      start: THURSDAY_START,
      cancelledStarts: [],
      keepThrough,
      locked: [],
    })!;
    expect(result.firstRemoved).toBeNull();
  });

  it("has no kept meeting when the end is before the series starts", () => {
    const early = keepThroughFor("date", { termEndYmd: null, todayYmd: "x", dateYmd: "2026-09-01" })!;
    const result = planSeriesEnd({ rule: WEEKLY_THU, start: THURSDAY_START, cancelledStarts: [], keepThrough: early, locked: [] })!;
    expect(result.lastKept).toBeNull();
  });
});

describe("choiceDetail", () => {
  it("shows the last meeting and the extra line for After today", () => {
    expect(
      choiceDetail(
        { lastLabel: "Tue, Dec 8", bumpedLabel: null, bumpReason: null, nothingToEnd: false },
        "Nothing after today stays on the calendar.",
      ),
    ).toBe("Tue, Dec 8. Nothing after today stays on the calendar.");
  });

  it("explains a move to the latest protected meeting", () => {
    expect(
      choiceDetail({ lastLabel: "Thu, Nov 19", bumpedLabel: "Dec 3", bumpReason: "notes", nothingToEnd: false }),
    ).toBe("Thu, Nov 19. Dec 3 already has notes, so it ends after Dec 3 instead.");
  });

  it("says when the series already ends by then", () => {
    expect(
      choiceDetail({ lastLabel: "Thu, Nov 19", bumpedLabel: null, bumpReason: null, nothingToEnd: true }),
    ).toBe("Thu, Nov 19. The series already ends by then.");
  });
});
