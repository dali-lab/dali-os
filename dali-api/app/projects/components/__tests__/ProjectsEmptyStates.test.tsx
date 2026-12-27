import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ProjectsEmpty } from "../ProjectsEmptyStates";

const render = (props: { searching: boolean; filtered: boolean }) =>
  renderToStaticMarkup(<ProjectsEmpty {...props} onClearFilters={vi.fn()} />);

describe("ProjectsEmpty", () => {
  it("shows the card grid when there are no projects", () => {
    const html = render({ searching: false, filtered: false });
    expect(html).toContain('data-empty-state-art="card-grid"');
    expect(html).toContain("No projects yet");
  });

  it("offers to clear a search with no matches", () => {
    const html = render({ searching: true, filtered: false });
    expect(html).toContain("data-no-results");
    expect(html).toContain('data-empty-state-art="search"');
    expect(html).toContain("No projects match");
    expect(html).toContain("Clear filters");
  });

  it("offers to clear the filters when filters hide every project", () => {
    const html = render({ searching: false, filtered: true });
    expect(html).toContain("data-no-results");
    expect(html).toContain("No projects match");
    expect(html).toContain("Clear filters");
  });
});
