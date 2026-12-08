import { describe, expect, it } from "vitest";
import {
  blocksForVersion,
  moveRank,
  parseRankedBlocks,
  rankedBlocksProblem,
  reorderBlockAnswers,
  responseChanges,
  suggestRankedBlocks,
  type RankedBlock,
} from "../ranked-blocks";
import type { Question } from "~/types";

const ref = (key: string): Question => ({
  key,
  type: "reference",
  required: true,
  data: { label: `Pick ${key}`, referenceSource: "projects:active-in-term", referenceTermId: "t27w" },
});
const text = (key: string): Question => ({ key, type: "textarea", required: true, data: { label: "Why?" } });
const page = (key: string): Question => ({ key, type: "pageBreak", required: false, data: { label: "Project Selection" } });

const QUESTIONS: Question[] = [
  { key: "learn", type: "text", required: true, data: { label: "What do you want to learn?" } },
  page("pb1"), ref("p1"), page("pb1b"), text("p1a"), text("p1b"), text("p1c"),
  page("pb2"), ref("p2"), page("pb2b"), text("p2a"), text("p2b"), text("p2c"),
  page("pb3"), ref("p3"), page("pb3b"), text("p3a"), text("p3b"), text("p3c"),
  { key: "other", type: "checkbox", required: false, data: { label: "Also", options: ["Hiring", "Teaching"] } },
];
const BLOCKS: RankedBlock[] = [
  { choiceKey: "p1", followUpKeys: ["p1a", "p1b", "p1c"] },
  { choiceKey: "p2", followUpKeys: ["p2a", "p2b", "p2c"] },
  { choiceKey: "p3", followUpKeys: ["p3a", "p3b", "p3c"] },
];

const BRUNO = {
  learn: "Product thinking",
  p1: "itc", p1a: "ITC excites", p1b: "ITC skills", p1c: "ITC vision",
  p2: "evergreen", p2a: "Evergreen excites", p2b: "Evergreen skills", p2c: "Evergreen vision",
  p3: "simplewaiver", p3a: "SW excites", p3b: "SW skills", p3c: "SW vision",
  other: ["Hiring"],
};

describe("reorderBlockAnswers", () => {
  it("moves each project together with its three explanations", () => {
    const next = reorderBlockAnswers(BRUNO, BLOCKS, [1, 2, 0]);
    expect(next).toMatchObject({
      p1: "evergreen", p1a: "Evergreen excites", p1b: "Evergreen skills", p1c: "Evergreen vision",
      p2: "simplewaiver", p2a: "SW excites", p2b: "SW skills", p2c: "SW vision",
      p3: "itc", p3a: "ITC excites", p3b: "ITC skills", p3c: "ITC vision",
    });
  });

  it("leaves every answer outside the blocks exactly as it was", () => {
    const next = reorderBlockAnswers(BRUNO, BLOCKS, [1, 2, 0]);
    expect(next.learn).toBe(BRUNO.learn);
    expect(next.other).toBe(BRUNO.other);
  });

  it("keeps a skipped follow-up missing rather than inventing a blank", () => {
    const { p2b: _skipped, ...partial } = BRUNO;
    const next = reorderBlockAnswers(partial, BLOCKS, [1, 0, 2]);
    expect(next).not.toHaveProperty("p1b");
    expect(next.p2b).toBe("ITC skills");
  });

  it("is the identity for the current order and refuses a broken order", () => {
    expect(reorderBlockAnswers(BRUNO, BLOCKS, [0, 1, 2])).toEqual(BRUNO);
    expect(() => reorderBlockAnswers(BRUNO, BLOCKS, [0, 0, 2])).toThrow();
    expect(() => reorderBlockAnswers(BRUNO, BLOCKS, [0, 1])).toThrow();
  });
});

describe("moveRank", () => {
  it("moves one rank and shifts the rest", () => {
    expect(moveRank([0, 1, 2], 0, 2)).toEqual([1, 2, 0]);
    expect(moveRank([0, 1, 2], 2, 0)).toEqual([2, 0, 1]);
    expect(moveRank([0, 1, 2], 0, 5)).toEqual([0, 1, 2]);
  });
});

describe("rankedBlocksProblem", () => {
  it("accepts matching blocks", () => {
    expect(rankedBlocksProblem(BLOCKS, QUESTIONS)).toBeNull();
  });

  it.each([
    ["one block", [BLOCKS[0]], "Add at least two ranked choices."],
    ["a shared question", [BLOCKS[0], { choiceKey: "p2", followUpKeys: ["p1a", "p2b", "p2c"] }], "A question can only belong to one ranked choice."],
    ["a missing question", [BLOCKS[0], { choiceKey: "gone", followUpKeys: ["p2a", "p2b", "p2c"] }], "A ranked choice uses a question that's no longer on the form."],
    ["a page break", [BLOCKS[0], { choiceKey: "p2", followUpKeys: ["pb2b", "p2b", "p2c"] }], "Page breaks and text blocks can't be part of a ranked choice."],
    ["a text choice", [{ choiceKey: "learn", followUpKeys: [] }, { choiceKey: "p2", followUpKeys: [] }], "Each ranked choice needs a dropdown, single choice or database list question."],
    ["uneven follow-ups", [BLOCKS[0], { choiceKey: "p2", followUpKeys: ["p2a"] }], "Every ranked choice needs the same kind of question and the same follow-up questions."],
  ])("rejects %s", (_name, blocks, message) => {
    expect(rankedBlocksProblem(blocks as RankedBlock[], QUESTIONS)).toBe(message);
  });
});

describe("suggestRankedBlocks", () => {
  it("finds the three project picks with their explanations across page breaks", () => {
    expect(suggestRankedBlocks(QUESTIONS)).toEqual(BLOCKS);
  });

  it("stops the last block where the follow-ups stop matching", () => {
    const withTail = [...QUESTIONS.slice(0, -1), text("extra"), QUESTIONS[QUESTIONS.length - 1]];
    expect(suggestRankedBlocks(withTail)).toEqual(BLOCKS);
  });

  it("works for single-choice picks with explanations on the same page", () => {
    const radio = (key: string): Question => ({ key, type: "radio", required: true, data: { label: key, options: ["A", "B", "C"] } });
    const qs = [radio("c1"), text("c1a"), text("c1b"), radio("c2"), text("c2a"), text("c2b")];
    expect(suggestRankedBlocks(qs)).toEqual([
      { choiceKey: "c1", followUpKeys: ["c1a", "c1b"] },
      { choiceKey: "c2", followUpKeys: ["c2a", "c2b"] },
    ]);
  });

  it("suggests nothing without a repeated choice", () => {
    expect(suggestRankedBlocks([ref("p1"), text("p1a")])).toEqual([]);
  });
});

describe("responseChanges", () => {
  const initial = { learn: "Product", p1: "itc", p1a: "ITC why", p2: "evergreen", p2a: "", p3: "sw", p3a: "SW why" };
  const blocks = [
    { choiceKey: "p1", followUpKeys: ["p1a"] },
    { choiceKey: "p2", followUpKeys: ["p2a"] },
    { choiceKey: "p3", followUpKeys: ["p3a"] },
  ];

  it("sends only what the new order and edits changed", () => {
    expect(responseChanges(initial, { ...initial, learn: "Design" }, blocks, [1, 2, 0])).toEqual({
      learn: "Design",
      p1: "evergreen", p1a: "",
      p2: "sw", p2a: "SW why",
      p3: "itc", p3a: "ITC why",
    });
  });

  it("sends nothing when nothing changed", () => {
    expect(responseChanges(initial, initial, blocks, [0, 1, 2])).toEqual({});
  });
});

describe("blocksForVersion", () => {
  const stored = { version: 1, blocks: BLOCKS };

  it("applies to any version carrying every block question", () => {
    expect(blocksForVersion(stored, QUESTIONS)).toEqual(BLOCKS);
  });

  it("is off for a version without one of the questions, and for junk", () => {
    expect(blocksForVersion(stored, QUESTIONS.filter((q) => q.key !== "p3c"))).toBeNull();
    expect(blocksForVersion({ blocks: "nope" }, QUESTIONS)).toBeNull();
    expect(parseRankedBlocks(null)).toBeNull();
  });
});
