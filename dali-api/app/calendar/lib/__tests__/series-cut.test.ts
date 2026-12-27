import { describe, expect, it } from "vitest";
import { planSeriesCut } from "~/calendar/lib/series-cut";

const NOW = new Date("2026-10-14T16:00:00Z");
const WEEKLY = "FREQ=WEEKLY;BYDAY=TU";
const START = new Date("2026-09-01T14:00:00Z");
const base = {
  rule: WEEKLY,
  selectedAt: START,
  newRule: WEEKLY,
  seriesStart: START,
  durationMinutes: 60,
  newDurationMinutes: 60,
  now: NOW,
};

describe("planSeriesCut", () => {
  it("cuts at the first future occurrence and moves it by the time shift", () => {
    const plan = planSeriesCut({ ...base, seriesStart: new Date(START.getTime() + 3_600_000) });
    expect(plan).toMatchObject({
      cut: new Date("2026-10-20T14:00:00Z"),
      newFirst: new Date("2026-10-20T15:00:00Z"),
      shiftMs: 3_600_000,
      parentRule: "FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z",
      continuedRule: WEEKLY,
    });
  });

  it("cuts for a duration-only change without moving keys", () => {
    expect(planSeriesCut({ ...base, newDurationMinutes: 90 })).toMatchObject({ shiftMs: 0 });
  });

  it("cuts for a rule change and starts the continuation on the new rule's first date", () => {
    const plan = planSeriesCut({ ...base, newRule: "FREQ=WEEKLY;BYDAY=WE" });
    expect(plan?.cut).toEqual(new Date("2026-10-20T14:00:00Z"));
    expect(plan?.newFirst).toEqual(new Date("2026-10-21T14:00:00Z"));
    expect(plan?.continuedRule).toBe("FREQ=WEEKLY;BYDAY=WE");
  });

  it("returns nothing when nothing about time or rule changed", () => {
    expect(planSeriesCut(base)).toBeNull();
  });

  it("edits in place when the series has not started yet", () => {
    expect(planSeriesCut({ ...base, now: new Date("2026-08-01T00:00:00Z"), newDurationMinutes: 90 })).toBeNull();
  });

  it("edits in place when no occurrence is left or the rule is removed", () => {
    expect(planSeriesCut({ ...base, rule: "FREQ=WEEKLY;BYDAY=TU;UNTIL=20260930T000000Z", newDurationMinutes: 90 })).toBeNull();
    expect(planSeriesCut({ ...base, newRule: null })).toBeNull();
  });

  it("keeps the remaining count on the continuation", () => {
    const plan = planSeriesCut({ ...base, rule: `${WEEKLY};COUNT=10`, newRule: `${WEEKLY};COUNT=10`, newDurationMinutes: 90 });
    expect(plan?.continuedRule).toBe(`${WEEKLY};COUNT=3`);
  });
});
