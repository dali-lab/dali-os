import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FeedbackResults, feedbackQuestionLines } from "../WrapUpTab";
import type { ResponsesSummary } from "~/forms/lib/version-summary";

const summary: ResponsesSummary = {
  total: 3,
  questions: [
    {
      key: "liked",
      number: 1,
      label: "What worked",
      answered: 3,
      skipped: 0,
      kind: "choice",
      bars: [
        { label: "Pace", count: 3, percent: 100 },
        { label: "Slides", count: 1, percent: 33 },
        { label: "Demos", count: 0, percent: 0 },
      ],
    },
    {
      key: "rating",
      number: 2,
      label: "Rating",
      answered: 3,
      skipped: 0,
      kind: "scale",
      average: 4.5,
      bars: [
        { label: "4", count: 1, percent: 50 },
        { label: "5", count: 1, percent: 50 },
      ],
    },
    { key: "f", number: 3, label: "Notes", answered: 1, skipped: 2, kind: "text" },
  ],
};

const rows = (n: number) => [
  { key: "liked", label: "What worked", value: "Pace, Slides" },
  { key: "rating", label: "Rating", value: "5" },
  { key: "f", label: "Notes", value: "notes.pdf", files: [{ name: "notes.pdf", key: "uploads/u/notes.pdf" }] },
].slice(0, n);

const render = (props: Partial<Parameters<typeof FeedbackResults>[0]["results"]> = {}, anonymous = false) =>
  renderToStaticMarkup(
    createElement(FeedbackResults, {
      anonymous,
      results: {
        responded: 3,
        eligible: 4,
        summary,
        submissions: [
          { id: "s1", rows: rows(2), submitterName: null },
          { id: "s2", rows: rows(3), submitterName: "Ada Example" },
          { id: "s3", rows: rows(1), submitterName: null },
        ],
        ...props,
      },
    }),
  );

describe("feedbackQuestionLines", () => {
  it("tallies each option once and leaves out options nobody picked", () => {
    const lines = feedbackQuestionLines(summary);
    expect(lines[0].tally).toBe("Pace (3), Slides (1)");
    expect(lines[1]).toMatchObject({ average: 4.5, tally: "4 (1), 5 (1)" });
  });
});

describe("FeedbackResults", () => {
  it("lists answers per question with averages, file links and no object dumps", () => {
    const html = render();
    expect(html).toContain("4.5 of 5");
    expect(html).toContain("3 of 4");
    expect(html).toContain("Pace (3), Slides (1)");
    expect(html).toContain("Pace, Slides");
    expect(html).toContain('href="/api/upload/raw?key=uploads%2Fu%2Fnotes.pdf"');
    expect(html).not.toContain("[object Object]");
    expect(html).not.toContain("Page 2");
    expect(html).toContain("Ada Example");
  });

  it("says where answers show up while there are none", () => {
    const html = render({ responded: 0, submissions: [] });
    expect(html).toContain("Answers show up here as people send the form");
  });

  it("keeps individual answers hidden under three anonymous responses", () => {
    const html = render({ responded: 2 }, true);
    expect(html).toContain("Answers stay hidden until at least 3 people reply");
    expect(html).not.toContain("Pace");
    expect(html).not.toContain("4.5");
  });
});

describe("FeedbackResults", () => {
  it("says when nobody answered a question", () => {
    const skipped = { id: "s1", rows: [], submitterName: null };
    const html = render({ summary: { total: 1, questions: [summary.questions[2]!] }, submissions: [skipped] });
    expect(html).toContain("Nobody answered this.");
    expect(render({})).not.toContain("Nobody answered this.");
  });
});
