import { describe, expect, it, vi } from "vitest";
import { scheduleSummary, sessionDay } from "~/education/lib/offering-schedule";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const tz = "America/New_York";
const at = (iso: string, minutes = 90) => ({
  datetime: iso,
  endsAt: new Date(new Date(iso).getTime() + minutes * 60_000).toISOString(),
});

describe("scheduleSummary", () => {
  it("says dates are to be decided with no sessions", () => {
    expect(scheduleSummary([], tz)).toEqual({
      range: "Dates TBD",
      pattern: null,
      patternWithRange: "Times to be posted",
    });
  });

  it("names the weekday and time for a weekly series", () => {
    const tuesdays = ["2027-01-12", "2027-01-19", "2027-01-26"].map((d) => at(`${d}T00:00:00Z`));
    expect(scheduleSummary(tuesdays, tz)).toEqual({
      range: "Jan 11 – 25",
      pattern: "Mondays, 7:00 – 8:30 PM",
      patternWithRange: "Mondays, Jan 11 – 25",
    });
  });

  it("drops the weekday and time when sessions vary", () => {
    const mixed = [at("2027-01-12T00:00:00Z"), at("2027-01-14T18:00:00Z", 60)];
    const out = scheduleSummary(mixed, tz);
    expect(out.pattern).toBeNull();
    expect(out.patternWithRange).toBe("Jan 11 – 14");
  });

  it("gives one date and its time for a single session", () => {
    expect(scheduleSummary([at("2026-11-18T22:00:00Z", 60)], tz)).toEqual({
      range: "Nov 18",
      pattern: "Wednesday, 5:00 – 6:00 PM",
      patternWithRange: "Wednesday, 5:00 – 6:00 PM",
    });
  });

  it("keeps both halves of the day when a session crosses noon", () => {
    expect(scheduleSummary([at("2026-11-18T16:00:00Z", 120)], tz).pattern).toBe(
      "Wednesday, 11:00 AM – 1:00 PM",
    );
  });
});

describe("sessionDay", () => {
  it("formats a short weekday and date in the viewer's zone", () => {
    expect(sessionDay("2027-01-12T00:00:00Z", tz)).toBe("Mon, Jan 11");
  });
});
