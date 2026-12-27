// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MonthGrid } from "./MonthGrid";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount(props: Partial<React.ComponentProps<typeof MonthGrid>> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(MonthGrid, {
        year: 2026,
        month: 10,
        selected: null,
        today: { y: 2026, m: 10, d: 4 },
        tabStopKey: "2026-11-01",
        onFocusKey: () => undefined,
        onPick: () => undefined,
        onNavigate: () => undefined,
        ...props,
      }),
    ),
  );
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("MonthGrid", () => {
  it("starts the week on Monday when asked", () => {
    mount({ weekStart: 1 });
    const headers = [...container.querySelectorAll("span")].slice(0, 7).map((s) => s.textContent);
    expect(headers).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
    const children = [...container.firstElementChild!.children];
    const first = children.findIndex((c) => (c as HTMLElement).dataset.day === "2026-11-01");
    expect(first - 7).toBe(6);
  });

  it("adds a week column and shades weeks when labelled", () => {
    mount({
      weekStart: 1,
      weekLabel: (k) => k.slice(8),
      isShaded: (k) => k === "2026-11-10",
    });
    expect(container.querySelector("[data-day='2026-11-10']")!.className).toContain("bg-os-accent-ink/10");
    expect(container.textContent).toContain("26");
  });

  it("picks a day and reports arrow keys", () => {
    const onPick = vi.fn();
    const onNavigate = vi.fn();
    mount({ onPick, onNavigate });
    const day = container.querySelector<HTMLButtonElement>("[data-day='2026-11-12']")!;
    act(() => day.click());
    expect(onPick).toHaveBeenCalledWith(2026, 10, 12);
    act(() => {
      day.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(onNavigate).toHaveBeenCalledWith(7);
  });

  it("disables out-of-range days", () => {
    mount({ isDisabled: (k) => k < "2026-11-05" });
    expect(container.querySelector<HTMLButtonElement>("[data-day='2026-11-04']")!.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>("[data-day='2026-11-05']")!.disabled).toBe(false);
  });
});
