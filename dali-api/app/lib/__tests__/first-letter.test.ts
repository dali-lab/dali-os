import { describe, expect, it } from "vitest";
import { firstLetter } from "~/lib/first-letter";

describe("firstLetter", () => {
  it.each([
    ["dali", "D"],
    ["  élan", "É"],
    ["🚀 Launch", "🚀"],
    ["🇺🇸 Tour", "🇺🇸"],
    ["👩‍👩‍👧 Family night", "👩‍👩‍👧"],
    ["", ""],
    ["   ", ""],
  ])("takes the first whole character of %j", (name, letter) => {
    expect(firstLetter(name)).toBe(letter);
  });
});
