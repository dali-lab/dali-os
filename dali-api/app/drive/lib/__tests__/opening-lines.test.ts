import { describe, expect, it } from "vitest";
import { openingLines } from "../opening-lines";

describe("openingLines", () => {
  it("keeps the first eight lines with words, trimmed", () => {
    const text = ["  Goals ", "", ...Array.from({ length: 12 }, (_, i) => `Line ${i}`)].join("\n");
    expect(openingLines(text)).toEqual(["Goals", "Line 0", "Line 1", "Line 2", "Line 3", "Line 4", "Line 5", "Line 6"]);
  });

  it("leaves out lines that only name a file, picture or address", () => {
    expect(
      openingLines(["photo.png (https://x.test/a.png)", "brief.pdf (/api/upload/raw?key=a)", "https://x.test/b", "/api/upload/raw?key=c", "cut.png (https://x.test/lo", "Real text"].join("\n")),
    ).toEqual(["Real text"]);
  });

  it("keeps prose with a link or brackets in it", () => {
    const lines = ["See https://x.test for more", "Budget (draft)", "Read (https://x.test) first"];
    expect(openingLines(lines.join("\n"))).toEqual(lines);
  });

  it("caps a long line, and gives nothing for an empty document", () => {
    expect(openingLines("a".repeat(500))[0]).toHaveLength(120);
    expect(openingLines(" \n\n")).toEqual([]);
  });
});
