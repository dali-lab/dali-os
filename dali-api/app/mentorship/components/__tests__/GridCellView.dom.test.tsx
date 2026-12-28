// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { GridCellView, NotePreview } from "../MentorGrid";
import type { GridCell, GridMenteeRow } from "../../lib/mentor-grid.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = { menteeId: "u1", projectId: "p1", domainId: "d1" } as GridMenteeRow;
const cell = (extra: Partial<GridCell>): GridCell => ({
  week: 4,
  weekOfIso: "2026-10-19T00:00:00Z",
  state: "submitted",
  due: false,
  noteId: "n4",
  vibe: "Good",
  canCreate: false,
  canOpen: true,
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

function render(c: GridCell, extra: { menteeName?: string; row?: GridMenteeRow } = {}) {
  act(() =>
    root.render(
      createElement(GridCellView, { cell: c, row, termId: "t1", highlightMissing: false, isCurrent: false, onOpenNote: () => {}, ...extra }),
    ),
  );
}

describe("GridCellView", () => {
  it("links a written week the viewer can open", () => {
    render(cell({}));
    expect(container.querySelector('a[href="/mentorship/notes/n4"]')).not.toBeNull();
  });

  it("rings a week on hover with a gap in the card's color, not white", () => {
    render(cell({}));
    expect(container.querySelector("a")!.className).toContain("hover:ring-offset-card");
  });

  it("names each written week by its number and vibe, so ten links don't all read 'Open note'", () => {
    render(cell({}));
    expect(container.querySelector("a")!.getAttribute("aria-label")).toBe("Week 4, Excellent, open note");
  });

  it.each([true, false])("prints the week number in full-strength card ink on a vibe color (can open: %s)", (canOpen) => {
    render(cell({ canOpen }));
    const dot = container.querySelector(".bg-os-green")!;
    expect(dot.className.split(/\s+/)).toContain("text-card");
    expect(dot.className).not.toMatch(/\btext-\S+\/\d+/);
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

  it("puts the mentee's name in each cell's name, so a column of mentees' weeks reads apart", () => {
    render(cell({ vibe: "Bad" }), { menteeName: "Sunny" });
    expect(container.querySelector("a")!.getAttribute("aria-label")).toBe("Sunny, week 4, Concerning, open note");
  });

  it("names an empty week as writing that mentee's note, without reading the digit twice", () => {
    render(cell({ state: "missing", noteId: null, vibe: null, canCreate: true }), { menteeName: "Sunny" });
    const button = container.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe("Write Sunny's week 4 note");
    expect(button.querySelector("span")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("marks the current week in semibold, not bold", () => {
    act(() =>
      root.render(createElement(GridCellView, { cell: cell({}), row, termId: "t1", highlightMissing: false, isCurrent: true, onOpenNote: () => {} })),
    );
    const num = container.querySelector("a span")!;
    expect(num.className).toContain("font-semibold");
    expect(num.className).not.toContain("font-bold");
  });

  it("draws an upcoming week dashed only for the mentor who can start it", () => {
    render(cell({ state: "future", noteId: null, vibe: null, canCreate: false }));
    expect(container.querySelector("span")!.className).not.toContain("border-dashed");
    render(cell({ state: "future", noteId: null, vibe: null, canCreate: true }));
    expect(container.querySelector("button")!.className).toContain("border-dashed");
  });

  it("starts loading the row's note previews when the pointer reaches a week", () => {
    const fetchMock = vi.fn().mockReturnValue(new Promise(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    const withNotes = { ...row, cells: [cell({ week: 1, noteId: "pa" }), cell({ week: 2, noteId: "pb" }), cell({ week: 3, state: "future", noteId: null })] } as GridMenteeRow;
    render(cell({ noteId: "pa" }), { row: withNotes });
    act(() => container.querySelector("a")!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["/api/mentorship/notes/pa", "/api/mentorship/notes/pb"]);
    vi.unstubAllGlobals();
  });

  it("shows a loading note preview as grey lines", () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    act(() => root.render(createElement(NotePreview, { noteId: "loading-1", week: 2 })));
    expect(container.querySelector('[role="status"]')!.getAttribute("aria-label")).toBe("Loading");
    expect(container.textContent).toBe("Week 2");
    expect(container.querySelector("span")!.className).toBe("text-xs text-muted-foreground");
    vi.unstubAllGlobals();
  });

  it("breaks a long pasted link inside the hover card instead of running past it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ contentJson: [{ type: "paragraph", content: [{ type: "text", text: "https://docs.google.com/document/d/1aBcDeFgHiJkLmNoPqRsTuVwXyZ" }] }] }))));
    await act(async () => {
      root.render(createElement(NotePreview, { noteId: "url-1", week: 2 }));
    });
    const text = [...container.querySelectorAll("span")].find((s) => s.textContent?.startsWith("https://"));
    expect(text?.className).toContain("wrap-anywhere");
    vi.unstubAllGlobals();
  });

  it("shows the rating as a pill in the preview, so a rated note with no words still shows something", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ contentJson: [] }))));
    await act(async () => {
      root.render(createElement(NotePreview, { noteId: "empty-rated", week: 3, vibe: "Good" }));
    });
    expect(container.textContent).toContain("Excellent");
    expect(container.textContent).not.toContain("Nothing written yet");
    vi.unstubAllGlobals();
  });

  it("still says nothing is written when there are no words and no rating", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ contentJson: [] }))));
    await act(async () => {
      root.render(createElement(NotePreview, { noteId: "empty-unrated", week: 3, vibe: null }));
    });
    expect(container.textContent).toContain("Nothing written yet");
    vi.unstubAllGlobals();
  });
});
