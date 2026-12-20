// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProjectIconPicker } from "../ProjectIconPicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount(props: Parameters<typeof ProjectIconPicker>[0]) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(ProjectIconPicker, props)));
}

const byText = (text: string) =>
  Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === text) as HTMLButtonElement | undefined;
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
const customInput = () => document.body.querySelector('[aria-label="Custom emoji"]');

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("ProjectIconPicker", () => {
  it("renders no controls when not editing", () => {
    mount({ iconEmoji: "🚀", editing: false, onChange: vi.fn() });
    expect(document.body.querySelector("button")).toBeNull();
  });

  it("picks an emoji and closes the panel", () => {
    const onChange = vi.fn();
    mount({ iconEmoji: null, editing: true, onChange });
    click(byText("Add icon")!);
    expect(customInput()).not.toBeNull();
    click(byText("🎯")!);
    expect(onChange).toHaveBeenCalledWith("🎯");
    expect(customInput()).toBeNull();
  });

  it("removes the current icon", () => {
    const onChange = vi.fn();
    mount({ iconEmoji: "🚀", editing: true, onChange });
    click(byText("🚀")!);
    click(byText("Remove")!);
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("closes on Escape without changing", () => {
    const onChange = vi.fn();
    mount({ iconEmoji: null, editing: true, onChange });
    click(byText("Add icon")!);
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(customInput()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("draws the empty Add icon chip in band colors on the band", () => {
    mount({ iconEmoji: null, editing: true, tone: "band", onChange: vi.fn() });
    const classes = byText("Add icon")!.className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["border-os-band-line", "text-os-on-band-meta"]));
    expect(classes).not.toContain("text-muted-foreground");
  });

  it("keeps the muted chip everywhere else", () => {
    mount({ iconEmoji: null, editing: true, onChange: vi.fn() });
    const classes = byText("Add icon")!.className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["border-border", "text-muted-foreground"]));
  });

  it("gives the empty chip a full-size tap target on touch screens", () => {
    mount({ iconEmoji: null, editing: true, onChange: vi.fn() });
    expect(byText("Add icon")!.className.split(" ")).toContain("touch:min-h-[40px]");
  });
});
