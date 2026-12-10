import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NoJourneysState, NoReviewsWaitingState } from "../JourneyEmptyStates";

describe("journey empty states", () => {
  it("draws path-flag when no journeys are published", () => {
    const html = renderToStaticMarkup(<NoJourneysState />);
    expect(html).toContain('data-empty-state-art="path-flag"');
    expect(html).toContain("No journeys yet");
  });

  it("draws graded-sheet when no work waits for review", () => {
    const html = renderToStaticMarkup(<NoReviewsWaitingState />);
    expect(html).toContain('data-empty-state-art="graded-sheet"');
    expect(html).toContain("Nothing waiting for review");
  });
});
