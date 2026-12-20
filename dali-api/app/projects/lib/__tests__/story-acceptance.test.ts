import { describe, expect, it } from "vitest";
import { appendAcceptanceCriteria, readStoryChecklist, splitAcceptanceCriteria } from "../story-acceptance";
import { CHECKLIST_MAX_ITEMS, CHECKLIST_MAX_TEXT } from "../task-checklist";

describe("splitAcceptanceCriteria", () => {
  const texts = (text: string) => splitAcceptanceCriteria(text).map((item) => item.text);

  it("splits on every kind of line break, trims and drops blank lines", () => {
    expect(texts("  One \n\nTwo\r\nThree\rFour\n   \n")).toEqual(["One", "Two", "Three", "Four"]);
  });

  it("strips bullet, number and checkbox markers", () => {
    expect(
      texts("- dash\n* star\n• dot\n+ plus\n1. one\n12) twelve\n[ ] box\n- [ ] dash box\n[x] ticked\n- [X] ticked dash"),
    ).toEqual(["dash", "star", "dot", "plus", "one", "twelve", "box", "dash box", "ticked", "ticked dash"]);
  });

  it("leaves text that only looks like a marker alone", () => {
    expect(texts("-no space\n1.5 seconds max\n2026 roadmap")).toEqual([
      "-no space",
      "1.5 seconds max",
      "2026 roadmap",
    ]);
  });

  it("drops a line that is only a marker", () => {
    expect(texts("- \n[ ]\nReal")).toEqual(["Real"]);
  });

  it("returns nothing for empty input", () => {
    expect(splitAcceptanceCriteria("")).toEqual([]);
    expect(splitAcceptanceCriteria(null)).toEqual([]);
    expect(splitAcceptanceCriteria(undefined)).toEqual([]);
  });

  it("brings ticked checkbox lines in checked and everything else unchecked", () => {
    expect(splitAcceptanceCriteria("[x] ticked\n- [X] ticked dash\n[ ] open\n[] empty\nplain")).toEqual([
      { text: "ticked", done: true },
      { text: "ticked dash", done: true },
      { text: "open", done: false },
      { text: "empty", done: false },
      { text: "plain", done: false },
    ]);
  });

  it("caps each line at the checklist text limit", () => {
    expect(texts("x".repeat(CHECKLIST_MAX_TEXT + 10))[0]).toHaveLength(CHECKLIST_MAX_TEXT);
  });
});

describe("readStoryChecklist", () => {
  it("returns nothing for a value that is not an array", () => {
    expect(readStoryChecklist(null)).toEqual([]);
    expect(readStoryChecklist({ text: "a" })).toEqual([]);
    expect(readStoryChecklist("a")).toEqual([]);
  });

  it("keeps well-formed items and drops malformed ones", () => {
    expect(
      readStoryChecklist([{ text: "a", done: true }, null, "b", { text: 3 }, { text: "  " }, { text: "c", done: "yes" }, { text: "d" }]),
    ).toEqual([
      { text: "a", done: true },
      { text: "c", done: false },
      { text: "d", done: false },
    ]);
  });
});

describe("appendAcceptanceCriteria", () => {
  it("appends ticked criteria as done", () => {
    expect(appendAcceptanceCriteria(null, "- [x] Shipped\n- [ ] Next")).toEqual([
      { text: "Shipped", done: true },
      { text: "Next", done: false },
    ]);
  });

  it("appends each line as an unchecked item after the existing ones", () => {
    expect(appendAcceptanceCriteria([{ text: "Existing", done: true }], "First\nSecond")).toEqual([
      { text: "Existing", done: true },
      { text: "First", done: false },
      { text: "Second", done: false },
    ]);
  });

  it("skips lines already on the checklist, ignoring case and spacing", () => {
    expect(appendAcceptanceCriteria([{ text: " Loads fast ", done: true }], "- loads FAST\nNew")).toEqual([
      { text: " Loads fast ", done: true },
      { text: "New", done: false },
    ]);
  });

  it("skips repeated lines within the criteria", () => {
    expect(appendAcceptanceCriteria(null, "Same\nsame\n* SAME")).toEqual([{ text: "Same", done: false }]);
  });

  it("is idempotent", () => {
    const once = appendAcceptanceCriteria(null, "A\nB");
    expect(appendAcceptanceCriteria(once, "A\nB")).toEqual(once);
  });

  it("returns the existing items unchanged for empty criteria", () => {
    expect(appendAcceptanceCriteria([{ text: "a", done: false }], "")).toEqual([{ text: "a", done: false }]);
    expect(appendAcceptanceCriteria(undefined, null)).toEqual([]);
  });

  it("starts fresh from a malformed checklist", () => {
    expect(appendAcceptanceCriteria({ broken: true }, "A")).toEqual([{ text: "A", done: false }]);
  });

  it("stops at the checklist item cap", () => {
    const full = Array.from({ length: CHECKLIST_MAX_ITEMS }, (_, i) => ({ text: `i${i}`, done: false }));
    expect(appendAcceptanceCriteria(full, "More")).toHaveLength(CHECKLIST_MAX_ITEMS);
  });
});
