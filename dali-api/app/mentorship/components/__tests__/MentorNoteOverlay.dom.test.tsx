// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { MentorNoteOverlay } from "~/mentorship/components/MentorNoteOverlay";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("MentorNoteOverlay", () => {
  it("opens at its full height while the note loads, so the card doesn't grow when it arrives", async () => {
    const Stub = createRoutesStub([
      { path: "/", Component: () => createElement(MentorNoteOverlay, { noteId: "n1", onClose: () => {} }) },
      { path: "/mentorship/notes/:id", loader: () => new Promise(() => {}) },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    const status = document.body.querySelector('[role="status"]');
    expect(status?.textContent).toContain("Loading notes");
    const card = status!.closest(".os-modal-card");
    expect(card?.className).toContain("h-[85vh]");
    expect(card?.className).toContain("max-h-[85vh]");
  });
});
