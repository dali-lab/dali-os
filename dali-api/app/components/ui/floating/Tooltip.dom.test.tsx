// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Tooltip } from "./Tooltip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function openRich(collisionBoundary?: (reference: Element) => Element | null) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <div data-panel="">
        <Tooltip variant="rich" content="Here, on time" collisionBoundary={collisionBoundary}>
          <button type="button">Ada</button>
        </Tooltip>
      </div>,
    ),
  );
  const trigger = container.querySelector("button")!;
  await act(async () => {
    trigger.focus();
    await new Promise((r) => setTimeout(r, 0));
  });
  return trigger;
}

describe("Tooltip rich variant", () => {
  it("keeps the tip inside the boundary the caller names, found from the trigger", async () => {
    const boundary = vi.fn((reference: Element) => reference.closest("[data-panel]"));
    const trigger = await openRich(boundary);
    expect(boundary).toHaveBeenCalledWith(trigger);
    expect(boundary.mock.results.some((r) => r.value === container.querySelector("[data-panel]"))).toBe(true);
  });

  it("caps its width to the room it has", async () => {
    await openRich();
    const tip = document.querySelector<HTMLElement>("[role=tooltip]")!;
    expect(tip.style.maxWidth).toMatch(/^\d+px$/);
  });
});
