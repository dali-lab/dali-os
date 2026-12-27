import { describe, it, expect } from "vitest";
import { excerpt, highlightParts, shortAge } from "~/lib/search-display";

describe("excerpt", () => {
  it("returns short text whole and on one line", () => {
    expect(excerpt("the query\n engine", "query")).toBe("the query engine");
  });

  it("starts near the first matched word and marks both cuts", () => {
    const text = `${"lead ".repeat(30)}query ${"tail ".repeat(60)}`;
    const out = excerpt(text, "query");
    expect(out.startsWith("…")).toBe(true);
    expect(out.endsWith("…")).toBe(true);
    expect(out).toContain("query");
    expect(out.length).toBeLessThanOrEqual(122);
  });

  it("does not mark a leading cut when the match is near the start", () => {
    const out = excerpt(`query ${"tail ".repeat(60)}`, "query");
    expect(out.startsWith("query")).toBe(true);
    expect(out.endsWith("…")).toBe(true);
  });

  it("returns nothing when no query word appears", () => {
    expect(excerpt("unrelated text", "query")).toBe("");
  });

  it("returns the start of the text for an empty query", () => {
    expect(excerpt("Find a room.", "")).toBe("Find a room.");
  });
});

describe("highlightParts", () => {
  it("marks every query word case-insensitively and keeps the original casing", () => {
    expect(highlightParts("Ada Lovelace notes", "ada notes")).toEqual([
      { text: "Ada", match: true },
      { text: " Lovelace ", match: false },
      { text: "notes", match: true },
    ]);
  });

  it("ignores punctuation in the query", () => {
    expect(highlightParts("Q&A", "q&a").filter((p) => p.match).map((p) => p.text)).toEqual(["Q", "A"]);
  });

  it("returns one plain part when nothing matches or the query is empty", () => {
    expect(highlightParts("plain", "zzz")).toEqual([{ text: "plain", match: false }]);
    expect(highlightParts("plain", "  ")).toEqual([{ text: "plain", match: false }]);
  });
});

describe("shortAge", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const H = 3_600_000;
  const D = 24 * H;

  it.each([
    [10 * 60_000, "now"],
    [3 * H, "3h"],
    [D, "1d"],
    [6 * D, "6d"],
    [14 * D, "2w"],
    [90 * D, "3mo"],
    [800 * D, "2y"],
  ])("formats %i ms as %s", (ms, label) => {
    expect(shortAge(ago(ms), now)).toBe(label);
  });

  it("is empty without a valid time and never negative", () => {
    expect(shortAge(undefined, now)).toBe("");
    expect(shortAge("nope", now)).toBe("");
    expect(shortAge(new Date(now + D).toISOString(), now)).toBe("now");
  });
});
