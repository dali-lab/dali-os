import { describe, expect, it } from "vitest";
import type { Question } from "~/types";
import { applyPages, generalPartsWithBreaks, pageOfPart, pageOfQuestion } from "../apply-pages";

const q = (key: string, data: Record<string, unknown> = {}): Question =>
  ({ key, type: "text", required: false, data: { label: key, ...data } }) as unknown as Question;
const br = (key: string, data: Record<string, unknown> = {}): Question =>
  ({ key, type: "pageBreak", required: false, data }) as unknown as Question;
const shape = (pages: ReturnType<typeof applyPages>) =>
  pages.map((p) => p.segments.map((s) => `${s.partId}:${s.questions.map((x) => x.key).join("+")}`));

describe("applyPages", () => {
  it("is one page when the author added no breaks", () => {
    const pages = applyPages([
      { id: "general-before", questions: [q("a")] },
      { id: "domain-1", questions: [q("b")] },
      { id: "general-after", questions: [q("c")] },
    ]);
    expect(shape(pages)).toEqual([["general-before:a", "domain-1:b", "general-after:c"]]);
  });

  it("starts a page at each break and carries the break's words", () => {
    const pages = applyPages([
      { id: "general-before", questions: [q("a"), br("p", { label: "More", description: "Nearly done" }), q("b")] },
      { id: "domain-1", questions: [q("c")] },
    ]);
    expect(shape(pages)).toEqual([["general-before:a"], ["general-before:b", "domain-1:c"]]);
    expect(pages[1].segments[0]).toMatchObject({ first: false, title: "More", subtitle: "Nearly done" });
    expect(pageOfPart(pages, "domain-1")).toBe(1);
    expect(pageOfQuestion(pages, "general-before", "a")).toBe(0);
    expect(pageOfQuestion(pages, "general-before", "b")).toBe(1);
  });

  it("makes no empty page from breaks at the ends or in a row", () => {
    const pages = applyPages([{ id: "general-before", questions: [br("p1"), q("a"), br("p2"), br("p3"), q("b"), br("p4")] }]);
    expect(shape(pages)).toEqual([["general-before:a"], ["general-before:b"]]);
    expect(pages[0].segments[0].first).toBe(true);
  });

  it("starts a page for a later part that opens with a break", () => {
    const pages = applyPages([
      { id: "general-before", questions: [q("a")] },
      { id: "domain-1", questions: [br("p"), q("b")] },
    ]);
    expect(shape(pages)).toEqual([["general-before:a"], ["domain-1:b"]]);
    expect(pages[1].segments[0].first).toBe(true);
  });

  it("keeps a part with no questions, and always has a page", () => {
    expect(shape(applyPages([{ id: "domain-1", questions: [] }]))).toEqual([["domain-1:"]]);
    expect(applyPages([])).toEqual([{ segments: [] }]);
  });
});

describe("generalPartsWithBreaks", () => {
  it("puts a break on the side of the question after it and drops a trailing one", () => {
    const { before, after } = generalPartsWithBreaks([q("a"), br("p"), q("z", { afterDomains: true }), br("end")], {});
    expect(before.map((x) => x.key)).toEqual(["a"]);
    expect(after.map((x) => x.key)).toEqual(["p", "z"]);
  });

  it("does not count a break whose rule is false", () => {
    const rule = { showIf: { question: "a", op: "is", value: "yes" } };
    const { before } = generalPartsWithBreaks([q("a"), br("p", rule), q("b")], { a: "no" });
    expect(before.map((x) => x.key)).not.toContain("p");
  });
});
