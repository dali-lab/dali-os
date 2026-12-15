import { describe, expect, it } from "vitest";
import { deadlineSuggestions, deadlineValueFor, dueChipLabel, parseTypedDate, type DeadlineContext } from "../deadline";
import type { FlatSprint } from "../sprints";

const DAY = 86_400_000;
const d = (y: number, m: number, day: number) => Date.UTC(y, m - 1, day);

function sprint(n: number, start: number, end: number): FlatSprint {
  return { number: n, startsOn: start, endsOn: end, dueDefault: end, termId: "t", termCode: "26F" };
}

const wednesday = d(2026, 11, 4);

function ctx(over: Partial<DeadlineContext> = {}): DeadlineContext {
  return {
    anchor: "Monday",
    todayMs: wednesday,
    sprint: sprint(5, d(2026, 11, 2), d(2026, 11, 8)),
    nextSprint: sprint(6, d(2026, 11, 9), d(2026, 11, 15)),
    milestones: [{ id: "m", title: "Midterm demo", startsOn: d(2026, 11, 23) }],
    termEndMs: d(2026, 12, 4),
    ...over,
  };
}

describe("deadlineSuggestions", () => {
  it("lists sprint end, next sprint end, milestone and term end for Monday sprints", () => {
    const s = deadlineSuggestions(ctx());
    expect(s.map((x) => x.label)).toEqual([
      "End of this sprint",
      "End of next sprint",
      "Before Midterm demo",
      "End of term",
    ]);
    expect(s.map((x) => x.dateMs)).toEqual([d(2026, 11, 8), d(2026, 11, 15), d(2026, 11, 22), d(2026, 12, 4)]);
  });

  it("marks only the sprint end as the default", () => {
    const s = deadlineSuggestions(ctx());
    expect(s.filter((x) => x.isSprintDefault).map((x) => x.id)).toEqual(["sprint-end"]);
  });

  it("uses meeting wording on meeting boards", () => {
    const s = deadlineSuggestions(ctx({ anchor: "Meeting" }));
    expect(s[0]!.label).toBe("Next meeting");
    expect(s[1]!.label).toBe("Meeting after next");
  });

  it("falls back to calendar weeks when the board has no sprints", () => {
    const s = deadlineSuggestions(ctx({ anchor: "None", sprint: null, nextSprint: null }));
    expect(s[0]).toMatchObject({ label: "End of this week", dateMs: d(2026, 11, 8), isSprintDefault: false });
    expect(s[1]).toMatchObject({ label: "End of next week", dateMs: d(2026, 11, 15) });
  });

  it("drops suggestions in the past and skips milestones already started", () => {
    const s = deadlineSuggestions(ctx({ milestones: [{ id: "m", title: "Kickoff", startsOn: d(2026, 11, 3) }] }));
    expect(s.map((x) => x.id)).not.toContain("milestone");
    const late = deadlineSuggestions(ctx({ termEndMs: d(2026, 10, 1) }));
    expect(late.map((x) => x.id)).not.toContain("term-end");
  });

  it("dedupes suggestions that land on the same day", () => {
    const s = deadlineSuggestions(ctx({ milestones: [{ id: "m", title: "Demo", startsOn: d(2026, 11, 16) }], termEndMs: d(2026, 11, 15) }));
    expect(s.filter((x) => x.dateMs === d(2026, 11, 15))).toHaveLength(1);
  });
});

describe("deadlineValueFor", () => {
  it("flags the sprint default and nothing else", () => {
    expect(deadlineValueFor(d(2026, 11, 8), ctx())).toEqual({ dueAt: "2026-11-08T00:00:00.000Z", dueAtDefault: true });
    expect(deadlineValueFor(d(2026, 11, 9), ctx()).dueAtDefault).toBe(false);
    expect(deadlineValueFor(d(2026, 11, 8), ctx({ anchor: "None" })).dueAtDefault).toBe(false);
  });
});

describe("parseTypedDate", () => {
  it("handles relative words", () => {
    expect(parseTypedDate("today", wednesday)).toBe(wednesday);
    expect(parseTypedDate("Tomorrow", wednesday)).toBe(wednesday + DAY);
    expect(parseTypedDate("in 3 days", wednesday)).toBe(wednesday + 3 * DAY);
    expect(parseTypedDate("in 2 weeks", wednesday)).toBe(wednesday + 14 * DAY);
    expect(parseTypedDate("next week", wednesday)).toBe(d(2026, 11, 9));
  });

  it("resolves a bare weekday to the next one and 'next fri' to Friday of next week", () => {
    expect(parseTypedDate("fri", wednesday)).toBe(d(2026, 11, 6));
    expect(parseTypedDate("wed", wednesday)).toBe(wednesday);
    expect(parseTypedDate("next fri", wednesday)).toBe(d(2026, 11, 13));
    expect(parseTypedDate("next monday", wednesday)).toBe(d(2026, 11, 9));
  });

  it("handles numeric and named dates", () => {
    expect(parseTypedDate("2026-12-01", wednesday)).toBe(d(2026, 12, 1));
    expect(parseTypedDate("11/20", wednesday)).toBe(d(2026, 11, 20));
    expect(parseTypedDate("11/20/27", wednesday)).toBe(d(2027, 11, 20));
    expect(parseTypedDate("nov 14", wednesday)).toBe(d(2026, 11, 14));
    expect(parseTypedDate("14 nov", wednesday)).toBe(d(2026, 11, 14));
    expect(parseTypedDate("Dec 5, 2027", wednesday)).toBe(d(2027, 12, 5));
  });

  it("rolls a past month and day into next year", () => {
    expect(parseTypedDate("oct 1", wednesday)).toBe(d(2027, 10, 1));
  });

  it("rejects what it cannot read", () => {
    expect(parseTypedDate("", wednesday)).toBeNull();
    expect(parseTypedDate("someday", wednesday)).toBeNull();
    expect(parseTypedDate("2026-02-30", wednesday)).toBeNull();
    expect(parseTypedDate("13/40", wednesday)).toBeNull();
  });
});

describe("dueChipLabel", () => {
  it("reads Due with the weekday and day, or No deadline", () => {
    expect(dueChipLabel("2026-11-05T00:00:00.000Z")).toBe("Due Thu, Nov 5");
    expect(dueChipLabel(null)).toBe("No deadline");
  });
});
