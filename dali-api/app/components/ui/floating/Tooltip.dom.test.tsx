// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Placement } from "@floating-ui/react";

const flipSpy = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock("@floating-ui/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@floating-ui/react")>();
  return {
    ...actual,
    flip: (options: unknown) => {
      flipSpy.calls.push(options);
      return actual.flip(options as never);
    },
  };
});

import { Tooltip } from "./Tooltip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function openRich(
  collisionBoundary?: (reference: Element) => Element | null,
  extra: { placement?: Placement; fallbackPlacements?: Placement[] } = {},
) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <div data-panel="">
        <Tooltip variant="rich" content="Here, on time" collisionBoundary={collisionBoundary} {...extra}>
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

  it("tries the caller's fallback placements in order, inside the boundary, judging only the side's own room", async () => {
    flipSpy.calls.length = 0;
    const boundary = (reference: Element) => reference.closest("[data-panel]");
    const trigger = await openRich(boundary, {
      placement: "right-start",
      fallbackPlacements: ["left-start", "bottom-start"],
    });
    const options = flipSpy.calls.at(-1) as (state: unknown) => unknown;
    expect(options({ elements: { reference: trigger } })).toEqual({
      padding: 8,
      boundary: container.querySelector("[data-panel]"),
      fallbackPlacements: ["left-start", "bottom-start"],
      crossAxis: false,
    });
  });

  it("keeps the default flip for callers that pass no fallbacks", async () => {
    flipSpy.calls.length = 0;
    const trigger = await openRich((reference) => reference.closest("[data-panel]"));
    const options = flipSpy.calls.at(-1);
    const resolved = typeof options === "function" ? options({ elements: { reference: trigger } }) : options;
    expect(resolved).toEqual({ padding: 8 });
  });
});
