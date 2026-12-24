// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NoResults } from "./NoResults";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("NoResults", () => {
  it("says what didn't match, without a drawing", () => {
    const html = renderToStaticMarkup(<NoResults title="No projects match">Nothing is paused.</NoResults>);
    expect(html).toContain("No projects match");
    expect(html).toContain("Nothing is paused.");
    expect(html).not.toContain("data-empty-state-art");
    expect(html).not.toContain("<button");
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
