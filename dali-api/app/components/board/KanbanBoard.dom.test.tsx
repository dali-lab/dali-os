// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { KanbanBoard, type KanbanColumn } from "./KanbanBoard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Card = { id: string; label: string };

const columns: KanbanColumn<Card>[] = [
  { id: "todo", title: "To do", cards: [{ id: "a", label: "Alpha" }] },
  { id: "doing", title: "Doing", cards: [] },
];

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function mount(overlay?: (id: string | null) => React.ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      createElement(KanbanBoard<Card>, {
        id: "dom-board",
        columns,
        getCardId: (c) => c.id,
        getCardData: (c) => ({ cardId: c.id }),
        renderCard: (c, { isDragging, dragHandleProps }) =>
          createElement(
            "div",
            { ...dragHandleProps, "data-card": c.id, "data-dragging": String(isDragging) },
            c.label,
          ),
        draggable: true,
      emptyLabel: "Nothing here",
        onDragEnd: () => {},
        renderOverlay: overlay,
      }),
    ),
  );
}

function startDrag() {
  const handle = host!.querySelector('[data-card="a"]')!;
  act(() => {
    handle.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
  });
  act(() => {
    document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 60, clientY: 40 }));
  });
}

describe("KanbanBoard drag overlay", () => {
  it("floats a copy of the dragged card when the board passes no renderOverlay", () => {
    mount();
    startDrag();

    const copies = document.querySelectorAll('[data-card="a"]');
    expect(copies).toHaveLength(2);
    const [source, floating] = Array.from(copies) as HTMLElement[];
    expect(source.dataset.dragging).toBe("true");
    expect(floating.dataset.dragging).toBe("false");
    expect(host!.querySelector('[data-testid="board-column"]')!.contains(floating)).toBe(false);
  });

  it("keeps the source card in place instead of translating it", () => {
    mount();
    startDrag();

    const wrapper = document.querySelector('[data-card="a"]')!.parentElement as HTMLElement;
    expect(wrapper.style.transform).toBe("");
  });

  it("uses a board's own renderOverlay when given", () => {
    mount((id) => (id ? createElement("div", { "data-overlay": id }, "Custom") : null));
    startDrag();

    expect(document.querySelector('[data-overlay="a"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-card="a"]')).toHaveLength(1);
  });
});
