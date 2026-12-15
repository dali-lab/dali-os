import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NoMilestones, NothingForWeek, TermNotSetUp } from "../MilestonesEmptyStates";

const flags = 'data-empty-state-art="flags-line"';

describe("milestones empty states", () => {
  it("explains a missing term", () => {
    const html = renderToStaticMarkup(<TermNotSetUp label="27W" />);
    expect(html).toContain(flags);
    expect(html).toContain("Term not set up");
    expect(html).toContain("27W isn&#x27;t set up yet");
  });

  it("shows the term and both actions when nothing is planned", () => {
    const html = renderToStaticMarkup(
      <NoMilestones termLabel="26F" actions={<><button>Fill from last term</button><button>Start blank</button></>} />,
    );
    expect(html).toContain(flags);
    expect(html).toContain("No milestones yet");
    expect(html).toContain("Nothing planned for 26F yet.");
    expect(html).toContain("Fill from last term");
    expect(html).toContain("Start blank");
  });

  it("names the empty week", () => {
    const html = renderToStaticMarkup(<NothingForWeek week={4} />);
    expect(html).toContain(flags);
    expect(html).toContain("Nothing for week 4 yet");
  });
});
