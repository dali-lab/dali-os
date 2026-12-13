import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MentorshipGridEmpty } from "../MentorshipEmptyStates";

describe("MentorshipGridEmpty", () => {
  it("asks for a term when none is selected", () => {
    const html = renderToStaticMarkup(<MentorshipGridEmpty termSelected={false} hasMentors={false} query="" />);
    expect(html).toContain('data-empty-state-art="pairs"');
    expect(html).toContain("No term selected");
  });

  it("shows search art when a query hides every mentor", () => {
    const html = renderToStaticMarkup(<MentorshipGridEmpty termSelected hasMentors query="  ada " />);
    expect(html).toContain('data-empty-state-art="search"');
    expect(html).toContain("No pairs match");
    expect(html).toContain("match &quot;ada&quot;");
  });

  it("shows the pairs art when the term has no pairs", () => {
    const html = renderToStaticMarkup(<MentorshipGridEmpty termSelected hasMentors={false} query="" />);
    expect(html).toContain('data-empty-state-art="pairs"');
    expect(html).toContain("No pairs this term");
  });
});
