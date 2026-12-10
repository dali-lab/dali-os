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

  it("shows search art for a search with no matches and no clear button", () => {
    const html = render({ searching: true, filtered: false });
    expect(html).toContain('data-empty-state-art="search"');
    expect(html).toContain("No projects match this search");
    expect(html).not.toContain("Clear the filters");
  });

  it("offers to clear the filters when filters hide every project", () => {
    const html = render({ searching: false, filtered: true });
    expect(html).toContain('data-empty-state-art="search"');
    expect(html).toContain("No projects match these filters");
    expect(html).toContain("Clear the filters");
  });
});
