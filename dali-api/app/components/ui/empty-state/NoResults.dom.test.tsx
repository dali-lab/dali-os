// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NoResults } from "./NoResults";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("NoResults", () => {
  it("shows the search drawing above what didn't match", () => {
    const html = renderToStaticMarkup(<NoResults title="No projects match">Nothing is paused.</NoResults>);
    expect(html).toContain("No projects match");
    expect(html).toContain("Nothing is paused.");
    expect(html.indexOf('data-empty-state-art="search"')).toBeGreaterThan(-1);
    expect(html.indexOf("data-empty-state-art")).toBeLessThan(html.indexOf("No projects match"));
    expect(html).not.toContain("<button");
  });

  it("keeps to words and the button when compact", () => {
    const html = renderToStaticMarkup(<NoResults compact title="No card holders match" onClear={() => {}} />);
    expect(html).not.toContain("data-empty-state-art");
    expect(html).toContain("No card holders match");
    expect(html).toContain("Clear filters");
  });

  it("clears the filters from its button", () => {
    const onClear = vi.fn();
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    act(() => root.render(<NoResults title="No projects match" onClear={onClear} />));
    const button = host.querySelector("button")!;
    expect(button.textContent).toBe("Clear filters");
    act(() => button.click());
    expect(onClear).toHaveBeenCalledOnce();
    act(() => root.unmount());
    host.remove();
  });
});
