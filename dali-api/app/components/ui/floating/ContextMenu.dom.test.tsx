// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { ContextMenu, LONG_PRESS_MS } from "./ContextMenu";
import { Menu } from "./Menu";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function mount(onClick = vi.fn()) {
  renderDom(
    <ContextMenu ariaLabel="Row actions" items={<Menu.Item>Move down</Menu.Item>}>
      <button type="button" className="row" onClick={onClick}>
        Row
      </button>
    </ContextMenu>,
  );
  return document.querySelector<HTMLButtonElement>("button.row")!;
}

const menu = () => document.querySelector("[role='menu']");

function pointer(target: Element, type: string, init: PointerEventInit = {}) {
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, ...init }));
  });
}

describe("ContextMenu long-press", () => {
  it("opens after a touch is held in place", () => {
    const row = mount();
    pointer(row, "pointerdown", { pointerType: "touch", clientX: 40, clientY: 50 });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS - 50));
    expect(menu()).toBeNull();
    act(() => void vi.advanceTimersByTime(60));
    expect(menu()?.textContent).toContain("Move down");
  });

  it("swallows the click that ends the long-press but not the next tap", () => {
    const onClick = vi.fn();
    const row = mount(onClick);
    pointer(row, "pointerdown", { pointerType: "touch" });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS));
    pointer(row, "pointerup", { pointerType: "touch" });
    act(() => row.click());
    expect(onClick).not.toHaveBeenCalled();
    pointer(row, "pointerdown", { pointerType: "touch" });
    pointer(row, "pointerup", { pointerType: "touch" });
    act(() => row.click());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does not open when the finger moves, lifts early or the pointer is cancelled", () => {
    const row = mount();
    pointer(row, "pointerdown", { pointerType: "touch", clientX: 10, clientY: 10 });
    pointer(row, "pointermove", { pointerType: "touch", clientX: 10, clientY: 30 });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS * 2));
    expect(menu()).toBeNull();

    pointer(row, "pointerdown", { pointerType: "touch" });
    pointer(row, "pointerup", { pointerType: "touch" });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS * 2));
    expect(menu()).toBeNull();

    pointer(row, "pointerdown", { pointerType: "touch" });
    pointer(row, "pointercancel", { pointerType: "touch" });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS * 2));
    expect(menu()).toBeNull();
  });

  it("tolerates a small wobble", () => {
    const row = mount();
    pointer(row, "pointerdown", { pointerType: "touch", clientX: 10, clientY: 10 });
    pointer(row, "pointermove", { pointerType: "touch", clientX: 14, clientY: 13 });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(menu()).not.toBeNull();
  });

  it("ignores a held mouse button and still opens on right-click", () => {
    const onClick = vi.fn();
    const row = mount(onClick);
    pointer(row, "pointerdown", { pointerType: "mouse" });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS * 2));
    expect(menu()).toBeNull();
    act(() => row.click());
    expect(onClick).toHaveBeenCalledTimes(1);
    act(() => void row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    expect(menu()).not.toBeNull();
  });

  it("keeps the child's class and turns off the iOS callout only on touch", () => {
    const row = mount();
    expect(row.className.split(" ")).toEqual(["row", "touch:select-none", "touch:[-webkit-touch-callout:none]"]);
  });
});

describe("ContextMenu long-press inside editable text", () => {
  it("leaves a press in a text field to the browser", () => {
    renderDom(
      <ContextMenu ariaLabel="Slide" items={<Menu.Item>Arrange</Menu.Item>}>
        <div>
          <div contentEditable suppressContentEditableWarning data-testid="text">
            Title
          </div>
        </div>
      </ContextMenu>,
    );
    pointer(document.querySelector("[data-testid='text']")!, "pointerdown", { pointerType: "touch" });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS * 2));
    expect(menu()).toBeNull();
  });
});
