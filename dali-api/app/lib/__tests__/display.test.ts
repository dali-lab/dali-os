import { describe, it, expect } from "vitest";
import { initialsFromName, userInitials, termCodeLabel, formatMonthDayTime } from "~/lib/display";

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

  it("returns ? for an empty string", () => {
    expect(initialsFromName("")).toBe("?");
  });

  it("returns ? for whitespace-only string", () => {
    expect(initialsFromName("   ")).toBe("?");
  });

  it("skips generational suffixes", () => {
    expect(initialsFromName("Bartholomew Fitzgerald-Montgomery III")).toBe("BF");
    expect(initialsFromName("Martin Luther King Jr.")).toBe("MK");
  });

  it("ignores a leading emoji instead of splitting it into a broken glyph", () => {
    expect(initialsFromName("🌻 Mira Chen")).toBe("MC");
  });

  it("keeps non-Latin and accented letters whole", () => {
    expect(initialsFromName("Łukasz Żółć")).toBe("ŁŻ");
  });

  it("returns ? for a name made only of symbols", () => {
    expect(initialsFromName("🌻🌻")).toBe("?");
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

describe("formatMonthDayTime", () => {
  const instant = "2026-11-12T19:00:00Z";

  it("renders the same string wherever the host runs, using the given zone", () => {
    expect(formatMonthDayTime(instant, "UTC")).toBe("Nov 12, 7:00 PM");
    expect(formatMonthDayTime(instant, "America/New_York")).toBe("Nov 12, 2:00 PM");
  });

  it("defaults to the lab zone", () => {
    expect(formatMonthDayTime(instant)).toBe("Nov 12, 2:00 PM");
  });

  it("shows a dash for a missing instant", () => {
    expect(formatMonthDayTime(null)).toBe("—");
    expect(formatMonthDayTime(undefined, "UTC")).toBe("—");
  });

  it("crosses the date line in the given zone", () => {
    expect(formatMonthDayTime("2026-11-13T02:30:00Z", "America/New_York")).toBe("Nov 12, 9:30 PM");
  });
});

describe("initialsFromName worst cases", () => {
  it.each([
    ["J", "J"],
    ["...", "?"],
    ["O'Brien", "OB"],
    ["ßeta Ng", "ßN"],
    ["Mary-Jane Smith", "MS"],
    ["van der Berg", "VB"],
    ["de la Cruz", "DC"],
    ['"Bobby" Smith', "BS"],
    ["(Jo) Li", "JL"],
    ["王小明", "王小"],
    ["محمد بن سلمان", "مس"],
  ])("%s -> %s", (name, expected) => {
    expect(initialsFromName(name)).toBe(expected);
  });
});

describe("usableNumberBounds and formatBound", () => {
  it("drops an unsatisfiable range and keeps one-sided and negative bounds", async () => {
    const { usableNumberBounds, formatBound } = await import("~/lib/display");
    expect(usableNumberBounds(10, 5)).toEqual({});
    expect(usableNumberBounds(-5, undefined)).toEqual({ min: -5, max: undefined });
    expect(usableNumberBounds(0, 0)).toEqual({ min: 0, max: 0 });
    expect(formatBound(1000000000)).toBe("1,000,000,000");
    expect(formatBound(0.25)).toBe("0.25");
  });
});
