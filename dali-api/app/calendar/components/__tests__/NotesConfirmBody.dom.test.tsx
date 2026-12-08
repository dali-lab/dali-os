// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { confirmGuestChange, NotesConfirmBody } from "~/calendar/components/NotesConfirmBody";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function show(node: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(node));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("NotesConfirmBody", () => {
  it("shows the body and the notes line", () => {
    show(createElement(NotesConfirmBody, { body: "Removes Lin Wu.", notes: ["Line one.", "Line two."] }));
    expect(container.textContent).toContain("Removes Lin Wu.");
    expect(container.textContent).toContain("Line one. Line two.");
  });

  it("shows only the notes line when there is no body", () => {
    show(createElement(NotesConfirmBody, { notes: ["Only this."] }));
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });
});

describe("confirmGuestChange", () => {
  const input = { added: ["Mei Chen"], removed: ["Lin Wu"], meetingTitle: "Sync", everyWeek: true };

  it("asks with Save and Keep guests", async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    await expect(confirmGuestChange({ confirm } as never, input)).resolves.toBe(true);
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Save guest changes?", confirmLabel: "Save", cancelLabel: "Keep guests" }),
    );
  });

  it("adds the reschedule line only when the time changed too", async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    await confirmGuestChange({ confirm } as never, { ...input, rescheduled: true });
    show(confirm.mock.calls[0]![0].description);
    expect(container.textContent).toContain("Notes stay with this meeting. Nothing moves.");
    act(() => root.unmount());
    container.remove();
    await confirmGuestChange({ confirm } as never, input);
    show(confirm.mock.calls[1]![0].description);
    expect(container.textContent).not.toContain("Nothing moves");
  });
});
