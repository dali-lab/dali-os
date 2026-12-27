import { describe, expect, it } from "vitest";
import { deadlineSuggestions, deadlineValueFor, dueChipLabel, epicSpanOptions, parseTypedDate, startSuggestions, type DeadlineContext } from "../deadline";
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

describe("startSuggestions", () => {
  const next = sprint(6, d(2026, 11, 9), d(2026, 11, 15));
  const blocker = (over: Partial<{ title: string; dueAt: string | null; status: string }> = {}) => ({
    title: "Design review",
    dueAt: "2026-11-10T00:00:00.000Z",
    status: "InProgress",
    ...over,
  });

  it("lists today, the next sprint and the day after an open blocker's deadline", () => {
    const out = startSuggestions({ todayMs: wednesday, nextSprint: next }, [blocker()]);
    expect(out.map((s) => [s.id, s.label, s.dateMs])).toEqual([
      ["today", "Today", d(2026, 11, 4)],
      ["next-sprint", "Start of next sprint", d(2026, 11, 9)],
      ["after-blocker", 'After "Design review" is done', d(2026, 11, 11)],
    ]);
  });

  it("leaves out the next sprint when the board has no sprints", () => {
    expect(startSuggestions({ todayMs: wednesday, nextSprint: null }, []).map((s) => s.id)).toEqual(["today"]);
  });

  it("ignores a blocker without a deadline and a finished blocker", () => {
    const out = startSuggestions({ todayMs: wednesday, nextSprint: next }, [blocker({ dueAt: null }), blocker({ status: "Done" }), blocker({ status: "Cancelled" })]);
    expect(out.map((s) => s.id)).toEqual(["today", "next-sprint"]);
  });

  it("waits for the blocker that finishes last", () => {
    const out = startSuggestions({ todayMs: wednesday, nextSprint: next }, [
      blocker({ title: "Early", dueAt: "2026-11-06T00:00:00.000Z" }),
      blocker({ title: "Late", dueAt: "2026-11-20T00:00:00.000Z" }),
    ]);
    expect(out.at(-1)).toMatchObject({ label: 'After "Late" is done', dateMs: d(2026, 11, 21) });
  });

  it("drops a start that is already in the past and a duplicate day", () => {
    const overdue = startSuggestions({ todayMs: wednesday, nextSprint: next }, [blocker({ dueAt: "2026-10-01T00:00:00.000Z" })]);
    expect(overdue.map((s) => s.id)).toEqual(["today", "next-sprint"]);
    const same = startSuggestions({ todayMs: d(2026, 11, 9), nextSprint: next }, []);
    expect(same.map((s) => s.id)).toEqual(["today"]);
  });
});

describe("epicSpanOptions", () => {
  const s5 = sprint(5, d(2026, 10, 26), d(2026, 11, 1));
  const s6 = sprint(6, d(2026, 11, 2), d(2026, 11, 8));
  const s7 = sprint(7, d(2026, 11, 9), d(2026, 11, 15));
  const s8 = sprint(8, d(2026, 11, 16), d(2026, 11, 22));
  const s9 = sprint(9, d(2026, 11, 23), d(2026, 11, 29));
  const all = [s5, s6, s7, s8, s9];
  const milestone = { title: "Final demo", startsOn: d(2026, 11, 20) };

  const ranges = (out: ReturnType<typeof epicSpanOptions>) => out.map((o) => [o.id, o.startMs, o.endMs]);

  it("lists this sprint, the next two, the milestone and the rest of the term", () => {
    const out = epicSpanOptions(all, [milestone], wednesday);
    expect(out.map((o) => o.label)).toEqual(["This sprint", "Next 2 sprints", "Until Final demo", "Rest of term"]);
    expect(ranges(out)).toEqual([
      ["this-sprint", s6.startsOn, s6.endsOn],
      ["next-two", s6.startsOn, s7.endsOn],
      ["milestone", s6.startsOn, s8.endsOn],
      ["rest-of-term", s6.startsOn, s9.endsOn],
    ]);
    expect(out[0]!.hint).toBe("Sprint 6 · Nov 2 – Nov 8");
    expect(out[1]!.hint).toBe("Sprints 6 – 7 · Nov 2 – Nov 15");
  });

  it("leaves out the milestone option when no lab milestone is coming", () => {
    expect(epicSpanOptions(all, [], wednesday).map((o) => o.id)).toEqual(["this-sprint", "next-two", "rest-of-term"]);
    expect(epicSpanOptions(all, [{ title: "Kickoff", startsOn: d(2026, 10, 1) }], wednesday).map((o) => o.id)).not.toContain("milestone");
  });

  it("ends the milestone range in the sprint before it starts", () => {
    const out = epicSpanOptions(all, [{ title: "Midterm", startsOn: d(2026, 11, 23) }], wednesday);
    expect(out.find((o) => o.id === "milestone")).toMatchObject({ endMs: s8.endsOn });
  });

  it("drops options that repeat another range in the last sprint of the term", () => {
    expect(epicSpanOptions(all, [milestone], d(2026, 11, 25)).map((o) => o.id)).toEqual(["this-sprint"]);
  });

  it("uses the next sprint to come when today falls between sprints", () => {
    expect(epicSpanOptions(all, [], d(2026, 10, 20))[0]).toMatchObject({ id: "this-sprint", startMs: s5.startsOn });
  });

  it("returns nothing without sprints or after the last one", () => {
    expect(epicSpanOptions([], [milestone], wednesday)).toEqual([]);
    expect(epicSpanOptions(all, [], d(2026, 12, 20))).toEqual([]);
  });

  it("stops the rest of term at the end of this sprint's term", () => {
    const other = { ...s9, termId: "t2", termCode: "27W" };
    const out = epicSpanOptions([s6, s7, s8, other], [], wednesday);
    expect(out.find((o) => o.id === "rest-of-term")).toMatchObject({ endMs: s8.endsOn });
  });
});
