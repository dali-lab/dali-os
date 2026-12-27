import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewsCard, type ReviewsCardReview } from "../ReviewsCard";

const review = (id: string, reviewerName: string, feedback: string): ReviewsCardReview => ({
  id,
  reviewerName,
  feedback,
  overallRecommendation: "Hire",
  scores: { c1: 4 },
  submittedAt: "2026-10-01T12:00:00.000Z",
});

const render = (props: Partial<Parameters<typeof ReviewsCard>[0]>) =>
  renderToStaticMarkup(
    createElement(ReviewsCard, {
      reviews: [review("r1", "Rae One", "Strong portfolio"), review("r2", "Sam Two", "Needs depth")],
      criteria: { c1: { label: "Craft", maxScore: 5 }, c2: { label: "Voice" } },
      ...props,
    }),
  );

describe("ReviewsCard", () => {
  it("says so when there are none", () => {
    const html = render({ reviews: [] });
    expect(html).toContain("No reviews yet.");
    expect(html).not.toContain(" in<");
  });

  it("lists every review with its recommendation, scores and feedback", () => {
    const html = render({});
    expect(html).toContain("2 in");
    for (const text of ["Rae One", "Strong portfolio", "Sam Two", "Needs depth", "Craft 4/5", "Hire"]) {
      expect(html).toContain(text);
    }
  });

  it("counts against everyone assigned, and marks a review that isn't in", () => {
    const html = render({
      reviews: [review("r1", "Rae One", "Good"), { id: "r3", reviewerName: "Lee Three" }],
      expected: 2,
    });
    expect(html).toContain("1 of 2 in");
    expect(html).toContain("In progress");
  });

  it("leaves off the maximum when there is none, and shows the key of a criterion that is gone", () => {
    const html = render({ reviews: [{ ...review("r1", "Rae One", ""), scores: { c2: 3, "crit-old": 2 } }] });
    expect(html).toContain("Voice 3, crit-old 2");
  });

  it("shows the reason for a no only when one was written", () => {
    expect(render({})).not.toContain("Reason, if we say no");
    const html = render({ reviews: [{ ...review("r1", "Rae One", ""), rejectionRationale: "Too early" }] });
    expect(html).toContain("Reason, if we say no");
    expect(html).toContain("Too early");
  });

  it("puts an editor in place of the reason, even an empty one", () => {
    const html = render({
      reviews: [{ ...review("r1", "Rae One", ""), rejectionRationale: "Old text" }],
      renderRejectionRationale: () => createElement("div", { "data-testid": "editor" }),
    });
    expect(html).toContain('data-testid="editor"');
    expect(html).not.toContain("Old text");
  });

  it("offers highlights only for a review that has some", () => {
    const reviews = [{ ...review("r1", "Rae One", ""), highlights: 2 }, { ...review("r2", "Sam Two", ""), highlights: 1 }, review("r3", "Lee", "")];
    const html = render({ reviews, highlightsFrom: "r1", onShowHighlights: () => {} });
    expect(html.match(/Highlights shown/g)).toHaveLength(1);
    expect(html.match(/Show highlights/g)).toHaveLength(1);
    expect(render({ reviews })).not.toContain("ighlights");
  });
});
