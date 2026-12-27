import { describe, it, expect } from "vitest";
import {
  formatDateRange,
  formatDateShort,
  formatDateTime,
  formatDay,
  formatDeadline,
  formatSessionWhen,
  formatTimeOnly,
  formatTimeRange,
  initialsFromName,
  termCodeLabel,
  termCodeOf,
  termSeason,
  userInitials,
} from "~/lib/display";

describe("initialsFromName", () => {
  it("returns first + last initial for a full name", () => {
    expect(initialsFromName("Jane Smith")).toBe("JS");
  });

  it("returns first two letters for a single-word name", () => {
    expect(initialsFromName("Jane")).toBe("JA");
  });

  it("ignores extra whitespace between and around words", () => {
    expect(initialsFromName("  Ada   Lovelace  ")).toBe("AL");
  });

  it("uses first and last word for names with many parts", () => {
    expect(initialsFromName("Mary Anne Jones")).toBe("MJ");
  });

  it("skips a suffix after the last name", () => {
    expect(initialsFromName("Bartholomew Fitzgerald-Montgomery III")).toBe("BF");
    expect(initialsFromName("Martin Luther King Jr.")).toBe("MK");
    expect(initialsFromName("Jane Smith PhD")).toBe("JS");
    expect(initialsFromName("Jane Ii")).toBe("JI");
  });

  it("keeps an emoji, a flag or an accent whole", () => {
    expect(initialsFromName("🚀 Launch")).toBe("🚀L");
    expect(initialsFromName("🇺🇸 👩‍💻")).toBe("🇺🇸👩‍💻");
    expect(initialsFromName("🚀🎉🎈")).toBe("🚀🎉");
    expect(initialsFromName("e\u0301lan")).toBe("E\u0301L");
  });

  it("returns ? for an empty string", () => {
    expect(initialsFromName("")).toBe("?");
  });

  it("returns ? for whitespace-only string", () => {
    expect(initialsFromName("   ")).toBe("?");
  });

  it("skips a leading emoji instead of splitting it into a broken character", () => {
    expect(initialsFromName("🌻 Sunny Nguyễn Thị Phương Thảo")).toBe("ST");
    expect(initialsFromName("🌻")).toBe("?");
  });

  it("skips name suffixes", () => {
    expect(initialsFromName("Bartholomew Fitzgerald-Montgomery III")).toBe("BF");
    expect(initialsFromName("Martin Luther King Jr.")).toBe("MK");
  });

  it("takes one letter for scripts without capitals", () => {
    expect(initialsFromName("محمد عبد الرحمن")).toBe("م");
    expect(initialsFromName("娜 李")).toBe("娜");
  });

  it("keeps accented letters whole", () => {
    expect(initialsFromName("Émile Zola")).toBe("ÉZ");
  });
});

describe("userInitials", () => {
  it("uses first and last name when both are present", () => {
    expect(userInitials({ firstName: "Jane", lastName: "Smith", email: "j@x.com" })).toBe("JS");
  });

  it("uses firstName alone when lastName is absent", () => {
    expect(userInitials({ firstName: "Alice", email: "alice@example.com" })).toBe("AL");
  });

  it("falls back to email local-part when no name fields", () => {
    expect(userInitials({ email: "jsmith@dartmouth.edu" })).toBe("JS");
  });

  it("handles short email local-parts gracefully", () => {
    expect(userInitials({ email: "a@x.com" })).toBe("A");
  });
});

describe("termCodeLabel", () => {
  it("spells out each season", () => {
    expect(termCodeLabel("26W")).toBe("Winter 2026");
    expect(termCodeLabel("26S")).toBe("Spring 2026");
    expect(termCodeLabel("26X")).toBe("Summer 2026");
    expect(termCodeLabel("27F")).toBe("Fall 2027");
  });

  it("passes unrecognized codes through unchanged", () => {
    expect(termCodeLabel("spring")).toBe("spring");
    expect(termCodeLabel("2026S")).toBe("2026S");
    expect(termCodeLabel("")).toBe("");
  });
});

describe("termSeason and termCodeOf", () => {
  it("names the season in lower case for a sentence", () => {
    expect(termSeason("27W")).toBe("winter");
    expect(termSeason("soon")).toBe("soon");
  });

  it("builds a code from a term", () => {
    expect(termCodeOf({ season: "X", year: 2026 })).toBe("26X");
    expect(termCodeOf({ season: "W", year: 2009 })).toBe("09W");
  });
});

describe("dates", () => {
  const now = new Date("2026-12-25T17:00:00Z");
  const ET = "America/New_York";
  const at = { now };

  it("leaves out the year inside this year", () => {
    expect(formatDateShort("2026-12-25T17:00:00Z", ET, at)).toBe("Dec 25");
    expect(formatDateShort("2026-01-02T17:00:00Z", ET, at)).toBe("Jan 2");
  });

  it("leaves out the year across New Year while it's still this term", () => {
    expect(formatDateShort("2027-01-22T17:00:00Z", ET, at)).toBe("Jan 22");
    expect(formatDateShort("2026-12-12T17:00:00Z", ET, { now: new Date("2027-01-10T17:00:00Z") })).toBe("Dec 12");
  });

  it("adds the year to any other date", () => {
    expect(formatDateShort("2028-01-24T17:00:00Z", ET, at)).toBe("Jan 24, 2028");
    expect(formatDateShort("2027-03-30T17:00:00Z", ET, at)).toBe("Mar 30, 2027");
    expect(formatDateShort("2025-11-30T17:00:00Z", ET, at)).toBe("Nov 30, 2025");
    expect(formatDay("2028-01-24T17:00:00Z", ET, at)).toBe("Mon, Jan 24, 2028");
  });

  it("uses the reader's zone for the day", () => {
    expect(formatDateShort("2026-11-13T02:30:00Z", ET, at)).toBe("Nov 12");
    expect(formatDateShort("2026-11-13T02:30:00Z", "UTC", at)).toBe("Nov 13");
  });

  it("adds the weekday to a day you plan around, and the time after it", () => {
    expect(formatDay("2026-12-27T17:00:00Z", ET, at)).toBe("Sun, Dec 27");
    expect(formatDateTime("2026-12-25T15:58:00Z", ET, at)).toBe("Fri, Dec 25, 10:58 AM");
    expect(formatDateTime("2026-12-25T15:58:00Z", "UTC", at)).toBe("Fri, Dec 25, 3:58 PM");
    expect(formatTimeOnly("2026-12-25T15:58:00Z", ET)).toBe("10:58 AM");
  });

  it("shows a dash when there is no date", () => {
    expect(formatDateTime(null)).toBe("—");
    expect(formatDateTime(undefined, "UTC")).toBe("—");
  });

  it("names the zone on a deadline", () => {
    expect(formatDeadline("2026-12-25T18:31:00Z", at)).toBe("Fri, Dec 25, 1:31 PM ET");
  });

  it("says AM or PM once when both ends share it", () => {
    expect(formatTimeRange("2026-12-25T18:00:00Z", "2026-12-25T19:00:00Z", ET)).toBe("1:00 – 2:00 PM");
    expect(formatTimeRange("2026-12-25T16:30:00Z", "2026-12-25T18:00:00Z", ET)).toBe("11:30 AM – 1:00 PM");
  });

  it("says the month once when a range stays inside it", () => {
    expect(formatDateRange("2026-12-21T17:00:00Z", "2026-12-27T17:00:00Z", ET, at)).toBe("Dec 21 – 27");
    expect(formatDateRange("2026-09-14T17:00:00Z", "2026-11-20T17:00:00Z", ET, at)).toBe("Sep 14 – Nov 20");
    expect(formatDateRange("2026-11-20T17:00:00Z", "2026-11-20T18:00:00Z", ET, at)).toBe("Nov 20");
  });

  it("puts the year at the end of a range in another year, or on both ends when they differ", () => {
    expect(formatDateRange("2028-01-04T17:00:00Z", "2028-01-08T17:00:00Z", ET, at)).toBe("Jan 4 – 8, 2028");
    expect(formatDateRange("2028-01-04T17:00:00Z", "2028-03-08T17:00:00Z", ET, at)).toBe("Jan 4 – Mar 8, 2028");
    expect(formatDateRange("2027-12-28T17:00:00Z", "2028-01-08T17:00:00Z", ET, at)).toBe("Dec 28, 2027 – Jan 8, 2028");
    expect(formatDateRange("2026-12-28T17:00:00Z", "2027-01-08T17:00:00Z", ET, at)).toBe("Dec 28 – Jan 8");
  });

  it("names the year once, at the end, when a heading asks for it", () => {
    const heading = { ...at, withYear: true };
    expect(formatDateRange("2026-12-21T17:00:00Z", "2026-12-27T17:00:00Z", ET, heading)).toBe("Dec 21 – 27, 2026");
    expect(formatDateRange("2026-11-30T17:00:00Z", "2026-12-05T17:00:00Z", ET, heading)).toBe("Nov 30 – Dec 5, 2026");
    expect(formatDateRange("2026-12-27T17:00:00Z", "2027-01-02T17:00:00Z", ET, heading)).toBe("Dec 27 – Jan 2, 2027");
    expect(formatDay("2026-12-25T17:00:00Z", ET, heading)).toBe("Fri, Dec 25, 2026");
  });

  it("puts a session's day and hours on one line", () => {
    expect(formatSessionWhen("2026-12-25T18:00:00Z", "2026-12-25T19:00:00Z", ET, at)).toBe("Fri, Dec 25, 1:00 – 2:00 PM");
    expect(formatSessionWhen("2026-12-25T18:00:00Z", null, ET, at)).toBe("Fri, Dec 25, 1:00 PM");
    expect(formatSessionWhen("2026-12-26T04:00:00Z", "2026-12-26T06:00:00Z", ET, at)).toBe(
      "Fri, Dec 25, 11:00 PM – Sat, Dec 26, 1:00 AM",
    );
  });
});
