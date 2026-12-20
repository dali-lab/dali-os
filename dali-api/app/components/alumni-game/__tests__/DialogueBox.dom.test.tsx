// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CHOICE_ARM_MS, DialogueBox } from "../DialogueBox";
import { REACTION_FRAME_MS } from "../reaction";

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

describe("DialogueBox portrait", () => {
  const frames = ["f1.png", "f2.png", "f3.png"];
  const src = () => container.querySelector(".ag-dialogue-portrait img")?.getAttribute("src");
  const render = (spec: { portrait: string; portraitFrames?: string[] }) =>
    act(() =>
      root.render(
        createElement(DialogueBox, { spec: { name: "Lorie", lines: ["hi"], ...spec }, onClose: () => {} }),
      ),
    );

  it("shows the still portrait when there are no frames", () => {
    render({ portrait: "still.png" });
    expect(src()).toBe("still.png");
  });

  it("loops through the reaction frames", () => {
    render({ portrait: "still.png", portraitFrames: frames });
    expect(src()).toBe("f1.png");
    act(() => vi.advanceTimersByTime(REACTION_FRAME_MS));
    expect(src()).toBe("f2.png");
    act(() => vi.advanceTimersByTime(REACTION_FRAME_MS));
    expect(src()).toBe("f3.png");
    act(() => vi.advanceTimersByTime(REACTION_FRAME_MS));
    expect(src()).toBe("f1.png");
  });

  it("holds the last frame when the alum prefers reduced motion", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") }));
    render({ portrait: "still.png", portraitFrames: frames });
    act(() => vi.advanceTimersByTime(REACTION_FRAME_MS * 5));
    expect(src()).toBe("f3.png");
    vi.unstubAllGlobals();
  });
});
