import { describe, expect, it } from "vitest";
import { expandSessionRepeat, MAX_REPEAT_SESSIONS } from "../session-repeat";

const start = new Date("2026-10-28T22:30:00Z");
const end = new Date("2026-10-29T00:00:00Z");
const iso = (slots: { datetime: Date }[]) => slots.map((s) => s.datetime.toISOString());

describe("expandSessionRepeat", () => {
  it("keeps the ET wall time across the fall DST change", () => {
    const slots = expandSessionRepeat(start, end, "RRULE:FREQ=WEEKLY;COUNT=3");
    expect(iso(slots)).toEqual(["2026-10-28T22:30:00.000Z", "2026-11-04T23:30:00.000Z", "2026-11-11T23:30:00.000Z"]);
    for (const s of slots) expect(s.endsAt!.getTime() - s.datetime.getTime()).toBe(90 * 60_000);
  });

  it("supports several weekdays and an until date", () => {
    const slots = expandSessionRepeat(start, end, "FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261110T045959Z");
    expect(iso(slots)).toEqual([
      "2026-10-28T22:30:00.000Z",
      "2026-11-02T23:30:00.000Z",
      "2026-11-04T23:30:00.000Z",
      "2026-11-09T23:30:00.000Z",
    ]);
    expect(slots.every((s) => s.endsAt.getTime() - s.datetime.getTime() === 90 * 60_000)).toBe(true);
  });

  it("caps an open-ended repeat", () => {
    expect(expandSessionRepeat(start, end, "FREQ=DAILY")).toHaveLength(MAX_REPEAT_SESSIONS);
  });

  it("returns nothing for rules it does not accept", () => {
    expect(expandSessionRepeat(start, end, "FREQ=HOURLY")).toEqual([]);
    expect(expandSessionRepeat(start, end, "nonsense")).toEqual([]);
    expect(expandSessionRepeat(start, end, `FREQ=DAILY;${"X".repeat(600)}`)).toEqual([]);
  });
});
