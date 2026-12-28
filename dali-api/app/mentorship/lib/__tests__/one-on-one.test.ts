import { describe, expect, it } from "vitest";
import { formatOneOnOne, isValidOneOnOne, oneOnOneFrom } from "../one-on-one";

describe("one-on-one", () => {
  it("formats the weekly slot as day and 12-hour time", () => {
    expect(formatOneOnOne({ weekday: 4, minute: 16 * 60, timeZone: "America/New_York" })).toBe("Thu, 4:00 PM");
    expect(formatOneOnOne({ weekday: 1, minute: 9 * 60 + 5, timeZone: "UTC" })).toBe("Mon, 9:05 AM");
    expect(formatOneOnOne({ weekday: 0, minute: 0, timeZone: "UTC" })).toBe("Sun, 12:00 AM");
    expect(formatOneOnOne({ weekday: 6, minute: 12 * 60 + 30, timeZone: "UTC" })).toBe("Sat, 12:30 PM");
  });

  it("names the slot's zone when the viewer is in a different one, and only then", () => {
    const slot = { weekday: 3, minute: 23 * 60 + 30, timeZone: "America/Argentina/Buenos_Aires" };
    expect(formatOneOnOne(slot, "America/New_York")).toBe("Wed, 11:30 PM GMT-3");
    expect(formatOneOnOne(slot, "America/Argentina/Buenos_Aires")).toBe("Wed, 11:30 PM");
    expect(formatOneOnOne(slot, "America/Argentina/Cordoba")).toBe("Wed, 11:30 PM");
    expect(formatOneOnOne(slot)).toBe("Wed, 11:30 PM");
  });

  it("only builds a slot when all three parts are set", () => {
    expect(oneOnOneFrom({ oneOnOneWeekday: 2, oneOnOneMinute: 600, oneOnOneTimeZone: "UTC" })).toEqual({ weekday: 2, minute: 600, timeZone: "UTC" });
    expect(oneOnOneFrom({ oneOnOneWeekday: 2, oneOnOneMinute: null, oneOnOneTimeZone: "UTC" })).toBeNull();
    expect(oneOnOneFrom({ oneOnOneWeekday: 0, oneOnOneMinute: 0, oneOnOneTimeZone: null })).toBeNull();
  });

  it("accepts only a real weekday and minute of the day", () => {
    expect(isValidOneOnOne({ weekday: 0, minute: 0 })).toBe(true);
    expect(isValidOneOnOne({ weekday: 6, minute: 1439 })).toBe(true);
    expect(isValidOneOnOne({ weekday: 7, minute: 0 })).toBe(false);
    expect(isValidOneOnOne({ weekday: 1, minute: 1440 })).toBe(false);
    expect(isValidOneOnOne({ weekday: 1.5, minute: 10 })).toBe(false);
  });
});
