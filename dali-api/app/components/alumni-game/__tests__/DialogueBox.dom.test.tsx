// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CHOICE_ARM_MS, DialogueBox } from "../DialogueBox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("DialogueBox choices", () => {
  it("ignores a click on a choice for 300 ms after the choices appear", async () => {
    const onPick = vi.fn();
    act(() =>
      root.render(
        createElement(DialogueBox, {
          spec: { name: "Tim", portrait: "", lines: ["hi"], choices: [{ label: "maybe later", onPick }] },
          onClose: () => {},
        }),
      ),
    );
    const choice = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("maybe later"))!;
    await act(async () => choice.click());
    expect(onPick).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(CHOICE_ARM_MS + 10);
    });
    await act(async () => choice.click());
    expect(onPick).toHaveBeenCalledTimes(1);
  });
});
