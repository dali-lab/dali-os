import { describe, expect, it } from "vitest";
import { MAX_DOC_TERMS, hasTranscriptLines, isNearName, termsFromDocs } from "~/calendar/lib/meeting-terms";

describe("termsFromDocs", () => {
  it("keeps names and acronyms two documents share, most widespread first", () => {
    const docs = [
      "Ignatius ships the Lanternbase scraper on LX3.",
      "Ask Ignatius about LanternDash and Lanternbase.",
      "The LX3 server and LanternDash are Ignatius's.",
    ];
    expect(termsFromDocs(docs)).toEqual(["Ignatius", "Lanternbase", "LanternDash", "LX3"]);
  });

  it("leaves out a word only one document uses, however often", () => {
    expect(termsFromDocs(["Basecamp Basecamp Basecamp", "nothing here"])).toEqual([]);
  });

  it("leaves out ordinary words that start sentences", () => {
    expect(termsFromDocs(["Share the draft. We share weekly.", "Share it again, then share notes."])).toEqual([]);
  });

  it("keeps a name someone sometimes types in lowercase", () => {
    expect(termsFromDocs(["Milo replies. Milo and milo", "Milo remembers"])).toEqual(["Milo"]);
  });

  it("ignores documents that hold a transcript", () => {
    const transcript = "Summary\n[04:06] Speaker 2: have the Dolly students engaged";
    expect(termsFromDocs([transcript, "[1:04:06] Ada: Dolly again", "Dolly"])).toEqual([]);
  });

  it("ignores links, emails and excluded words", () => {
    const doc = "https://example.com/Secret Ada@Example.edu Grace met Lanternbase";
    expect(termsFromDocs([doc, doc], ["grace"])).toEqual(["Lanternbase"]);
  });

  it("caps the list", () => {
    const doc = Array.from({ length: MAX_DOC_TERMS + 20 }, (_, i) => `T${i}`).join(" ");
    expect(termsFromDocs([doc, doc])).toHaveLength(MAX_DOC_TERMS);
  });

  it("is empty with no documents", () => {
    expect(termsFromDocs([])).toEqual([]);
  });
});

describe("hasTranscriptLines", () => {
  it("doesn't mistake a cited time for a transcript", () => {
    expect(hasTranscriptLines("Launch moved to January 2:42 2:51\n10:30 standup: moved")).toBe(false);
  });
});

describe("isNearName", () => {
  it.each([
    ["Katherine", "Katharine", true],
    ["Lori", "Lorie", true],
    ["Katherine", "Tobias", false],
    ["Ana", "Ann", false],
    ["Jose", "José", true],
    ["", "Ada", false],
  ])("%s / %s is %s", (a, b, near) => {
    expect(isNearName(a, b)).toBe(near);
  });
});
