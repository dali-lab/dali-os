// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardCard } from "./BoardCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onOpen = vi.fn();

beforeEach(() => {
  onOpen.mockReset();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root.render(
      <BoardCard isDragging={false} onOpen={onOpen} hasControls>
        <button type="button">Renew</button>
      </BoardCard>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function press(on: Element, key: string) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => void on.dispatchEvent(event));
  return event;
}

describe("BoardCard keyboard", () => {
  it.each(["Enter", " "])("leaves %j on a button inside the card to the button", (key) => {
    expect(press(host.querySelector("button")!, key).defaultPrevented).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it.each(["Enter", " "])("opens the card on %j when the card itself has focus", (key) => {
    expect(press(host.querySelector('[role="group"]')!, key).defaultPrevented).toBe(true);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
