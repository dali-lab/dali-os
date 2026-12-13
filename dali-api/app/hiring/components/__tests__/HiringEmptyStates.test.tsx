import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NoAcceptedApplicantsState, NoApplicationCyclesState, NoInterviewsState } from "../HiringEmptyStates";

describe("hiring empty states", () => {
  it("tells Core and reviewers apart with the same art", () => {
    const core = renderToStaticMarkup(<NoApplicationCyclesState isCore />);
    expect(core).toContain('data-empty-state-art="application-stack"');
    expect(core).toContain("No application cycles yet");
    const reviewer = renderToStaticMarkup(<NoApplicationCyclesState isCore={false} />);
    expect(reviewer).toContain('data-empty-state-art="application-stack"');
    expect(reviewer).toContain("No cycles to review");
  });

  it("draws person-check and names the scope of the missing applicants", () => {
    const cycle = renderToStaticMarkup(<NoAcceptedApplicantsState inDomain={false} allCycles={false} />);
    expect(cycle).toContain('data-empty-state-art="person-check"');
    expect(cycle).toContain("No accepted applicants yet");
    expect(cycle).toContain("accepted in this cycle show up");
    expect(renderToStaticMarkup(<NoAcceptedApplicantsState inDomain allCycles />)).toContain(
      "accepted in this domain across cycles show up",
    );
  });

  it("draws week-slot for none scheduled and search for a filtered list", () => {
    const none = renderToStaticMarkup(<NoInterviewsState filtered={false} />);
    expect(none).toContain('data-empty-state-art="week-slot"');
    expect(none).toContain("No interviews scheduled yet");
    const filtered = renderToStaticMarkup(<NoInterviewsState filtered />);
    expect(filtered).toContain('data-empty-state-art="search"');
    expect(filtered).toContain("No interviews match these filters");
  });
});
