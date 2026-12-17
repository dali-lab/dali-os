// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { GridCellView } from "../MentorGrid";
import type { GridCell, GridMenteeRow } from "../../lib/mentor-grid.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = { menteeId: "u1", projectId: "p1", domainId: "d1" } as GridMenteeRow;
const cell = (extra: Partial<GridCell>): GridCell => ({
  week: 4,
  weekOfIso: "2026-10-19T00:00:00Z",
  state: "submitted",
  noteId: "n4",
  vibe: "Good",
  canCreate: false,
  ...extra,
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(c: GridCell) {
  act(() =>
    root.render(
      createElement(GridCellView, { cell: c, row, termId: "t1", highlightMissing: false, isCurrent: false, onOpenNote: () => {} }),
    ),
  );
}

describe("GridCellView", () => {
  it("links a written week the viewer can open", () => {
    render(cell({}));
    expect(container.querySelector('a[href="/mentorship/notes/n4"]')).not.toBeNull();
  });

  it("names each written week by its number and vibe, so ten links don't all read 'Open note'", () => {
    render(cell({}));
    expect(container.querySelector("a")!.getAttribute("aria-label")).toBe("Week 4, Excellent, open note");
  });

  it("gives every cell a 44px tall touch target that stays out of the next week", () => {
    render(cell({}));
    const cls = container.querySelector("a")!.className;
    expect(cls).toContain("touch:before:-inset-y-[10px]");
    expect(cls).toContain("touch:before:-inset-x-[3px]");
  });

  it("shows a written week the viewer can't open as a plain dot, not a link", () => {
    render(cell({ canOpen: false }));
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("Week 4, note written");
  });
});
