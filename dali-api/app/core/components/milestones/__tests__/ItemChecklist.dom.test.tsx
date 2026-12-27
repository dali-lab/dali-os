// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ItemChecklist } from "../ItemChecklist";

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
});

function render(items = [{ id: "i1", title: "File issues", done: false, checkedBy: [] }], tickable = false, footer?: ReactNode) {
  const handlers = { onAdd: vi.fn(), onRename: vi.fn(), onRemove: vi.fn(), onClear: vi.fn(), onToggle: tickable ? vi.fn() : undefined };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<ItemChecklist items={items} {...handlers} footer={footer} />));
  return handlers;
}

const input = () => document.querySelector<HTMLInputElement>('input[aria-label="New checklist item"]')!;

function type(value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const press = (key: string) =>
  act(() => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });

describe("ItemChecklist", () => {
  it("lists the items", () => {
    render([
      { id: "i1", title: "File issues", done: false, checkedBy: [] },
      { id: "i2", title: "Fix one", done: false, checkedBy: [] },
    ]);
    expect(document.body.textContent).not.toContain("Checklist for each project");
    expect([...document.querySelectorAll("[data-checklist] li")]).toHaveLength(2);
  });

  it("adds a trimmed item on Enter and clears the box", () => {
    const h = render();
    type("  Triage them ");
    press("Enter");
    expect(h.onAdd).toHaveBeenCalledWith("Triage them");
    expect(input().value).toBe("");
  });

  it("doesn't add an item while Enter is picking a word", () => {
    const h = render();
    type("Tri");
    act(() => void input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true })));
    expect(h.onAdd).not.toHaveBeenCalled();
    press("Enter");
    expect(h.onAdd).toHaveBeenCalledExactlyOnceWith("Tri");
  });

  it("stops a rename at the same length as a new item", () => {
    render();
    const rename = document.querySelector<HTMLInputElement>('input[aria-label="Checklist item"]')!;
    expect(rename.maxLength).toBe(input().maxLength);
    expect(rename.maxLength).toBeGreaterThan(0);
  });

  it("ignores a blank item", () => {
    const h = render();
    type("   ");
    press("Enter");
    expect(h.onAdd).not.toHaveBeenCalled();
  });

  it("removes one item or the whole checklist", () => {
    const h = render();
    act(() => document.querySelector<HTMLElement>('[aria-label="Remove File issues"]')!.click());
    expect(h.onRemove).toHaveBeenCalledWith("i1");
    act(() => document.querySelector<HTMLElement>('[aria-label="Remove checklist"]')!.click());
    expect(h.onClear).toHaveBeenCalled();
  });

  it("stops taking items at 30", () => {
    const h = render(Array.from({ length: 30 }, (_, i) => ({ id: `i${i}`, title: `t${i}`, done: false, checkedBy: [] })));
    expect(input().disabled).toBe(true);
    expect(input().placeholder).toBe("This checklist is full");
    type("More");
    press("Enter");
    expect(h.onAdd).not.toHaveBeenCalled();
  });

  it("shows plain bullets when project teams tick the list", () => {
    render();
    expect(document.querySelector('[data-checklist] li [role="checkbox"]')).toBeNull();
  });

  it("ticks items in place for a Core milestone", () => {
    const h = render(
      [
        { id: "i1", title: "Book rooms", done: false, checkedBy: [] },
        { id: "i2", title: "Send invites", done: true, checkedBy: [] },
      ],
      true,
    );
    const boxes = [...document.querySelectorAll<HTMLButtonElement>('[data-checklist] li [role="checkbox"]')];
    expect(boxes.map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "true"]);
    expect(boxes[0]!.getAttribute("aria-label")).toBe("Done: Book rooms");
    act(() => boxes[0]!.click());
    expect(h.onToggle).toHaveBeenCalledWith("i1", true);
    expect(boxes[0]!.getAttribute("aria-checked")).toBe("true");
    act(() => boxes[1]!.click());
    expect(h.onToggle).toHaveBeenLastCalledWith("i2", false);
  });

  it("puts the footer inside the box, and leaves it out when there is none", () => {
    render(undefined, false, <span data-footer>1 of 5 projects done</span>);
    const box = document.querySelector("[data-checklist] > div")!;
    expect(box.querySelector("[data-footer]")).not.toBeNull();
    act(() => root!.unmount());
    render();
    expect(document.querySelector("[data-checklist] .border-t")).toBeNull();
  });
});
