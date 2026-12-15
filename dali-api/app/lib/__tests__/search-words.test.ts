import { describe, expect, it } from "vitest";
import { queryWords, wordClauses } from "~/lib/search-words";

describe("queryWords", () => {
  it.each([
    ["ui/ux", ["ui", "ux"]],
    ["ui ux", ["ui", "ux"]],
    ["Design + Staff", ["design", "staff"]],
    ["a-b — c · d, e", ["a", "b", "c", "d"]],
    ["  UI/UX   Lead ", ["ui", "ux", "lead"]],
    ["26F", ["26f"]],
    ["++", []],
  ])("splits %j on whitespace and punctuation", (q, words) => {
    expect(queryWords(q)).toEqual(words);
  });

  it("keeps accented letters", () => {
    expect(queryWords("Zoë Müller")).toEqual(["zoë", "müller"]);
  });

  it("caps the number of words", () => {
    expect(queryWords("a b c d e f")).toHaveLength(4);
  });
});

describe("wordClauses", () => {
  const fields = (l: unknown) => [{ title: l }, { body: l }];

  it("builds one OR over the fields per word", () => {
    expect(wordClauses("ui/ux", fields)).toEqual(
      ["ui", "ux"].map((w) => ({
        OR: [
          { title: { contains: w, mode: "insensitive" } },
          { body: { contains: w, mode: "insensitive" } },
        ],
      })),
    );
  });

  it("falls back to the whole query when it has no word characters", () => {
    expect(wordClauses("++", fields)).toEqual([
      { OR: [{ title: { contains: "++", mode: "insensitive" } }, { body: { contains: "++", mode: "insensitive" } }] },
    ]);
  });
});
