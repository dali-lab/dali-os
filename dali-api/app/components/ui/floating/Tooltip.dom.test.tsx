// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { renderDom } from "~/test-utils/render";
import { Tooltip } from "./Tooltip";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => vi.useRealTimers());

const tips = () => [...document.querySelectorAll("[role='tooltip']")].map((t) => t.textContent);
const enter = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("mouseenter")); });
const leave = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("mouseleave")); });

describe("Tooltip", () => {
  it("waits out the delay on first hover, then opens the next tip at once when moving straight to it", async () => {
    vi.useFakeTimers();
    const { container } = renderDom(
      <div>
        <Tooltip content="Week 1">
          <button type="button">1</button>
        </Tooltip>
        <Tooltip content="Week 2">
          <button type="button">2</button>
        </Tooltip>
      </div>,
    );
    const [a, b] = [...container.querySelectorAll("button")];
    enter(a);
    expect(tips()).toEqual([]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    expect(tips()).toEqual(["Week 1"]);
    leave(a);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    enter(b);
    expect(tips()).toContain("Week 2");
  });

  it("cuts the last tip's fade when the next one opens at once, so the two never stack", async () => {
    vi.useFakeTimers();
    const { container } = renderDom(
      <div>
        <Tooltip content="Week 1">
          <button type="button">1</button>
        </Tooltip>
        <Tooltip content="Week 2">
          <button type="button">2</button>
        </Tooltip>
      </div>,
    );
    const [a, b] = [...container.querySelectorAll("button")];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    enter(a);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    leave(a);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(tips()).toEqual(["Week 1"]);
    enter(b);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(tips()).toEqual(["Week 2"]);
  });

  it("goes back to waiting once the last tip closed a while ago", async () => {
    vi.useFakeTimers();
    const { container } = renderDom(
      <div>
        <Tooltip content="Week 1">
          <button type="button">1</button>
        </Tooltip>
        <Tooltip content="Week 2">
          <button type="button">2</button>
        </Tooltip>
      </div>,
    );
    const [a, b] = [...container.querySelectorAll("button")];
    enter(a);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    leave(a);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    enter(b);
    expect(tips()).not.toContain("Week 2");
  });

  it("lets Escape on a focused icon's name tip reach the dialog around it", () => {
    const reached = vi.fn();
    document.addEventListener("keydown", reached);
    const { container } = renderDom(
      <Tooltip content="Clear">
        <button type="button">x</button>
      </Tooltip>,
    );
    const button = container.querySelector("button")!;
    act(() => button.focus());
    act(() => {
      button.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(reached).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", reached);
  });

  it("dresses a card tip in the app's card corner and surface", () => {
    const { container } = renderDom(
      <Tooltip content="Week 2" variant="card">
        <button type="button">2</button>
      </Tooltip>,
    );
    act(() => container.querySelector("button")!.focus());
    const card = document.querySelector("[role='tooltip'] > div")!;
    expect(card.className).toContain("rounded-os-card");
    expect(card.className).toContain("bg-os-card");
    expect(card.className).not.toContain("!");
  });

  it("keeps a card tip to looking, not hovering: the pointer passes through it", () => {
    const { container } = renderDom(
      <Tooltip content="Week 2" variant="card">
        <button type="button">2</button>
      </Tooltip>,
    );
    act(() => container.querySelector("button")!.focus());
    expect(document.querySelector("[role='tooltip']")!.className).toContain("pointer-events-none");
  });

  it("shows one card at a time: opening the next closes the one still up, with no fade", async () => {
    vi.useFakeTimers();
    const { container } = renderDom(
      <div>
        <Tooltip content="Week 1" variant="card">
          <button type="button">1</button>
        </Tooltip>
        <Tooltip content="Week 2" variant="card">
          <button type="button">2</button>
        </Tooltip>
      </div>,
    );
    const [a, b] = [...container.querySelectorAll("button")];
    enter(a);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    expect(tips()).toEqual(["Week 1"]);
    enter(b);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    expect(tips()).toEqual(["Week 2"]);
  });

  it("closes an open card the moment its tip is switched off, instead of leaving it up", async () => {
    vi.useFakeTimers();
    const tip = (disabled: boolean) => (
      <Tooltip content="Week 3" variant="card" disabled={disabled}>
        <button type="button">3</button>
      </Tooltip>
    );
    const { container, rerender } = renderDom(tip(false));
    enter(container.querySelector("button")!);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    expect(tips()).toEqual(["Week 3"]);
    rerender(tip(true));
    expect(tips()).toEqual([]);
    // Switched back on (the note card closed): it does not come back by itself.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    rerender(tip(false));
    expect(tips()).toEqual([]);
  });

  it("moving straight from one cell to the next, in one event, leaves no fading card behind", async () => {
    vi.useFakeTimers();
    const { container } = renderDom(
      <div>
        <Tooltip content="Week 1" variant="card">
          <button type="button">1</button>
        </Tooltip>
        <Tooltip content="Week 2" variant="card">
          <button type="button">2</button>
        </Tooltip>
      </div>,
    );
    const [a, b] = [...container.querySelectorAll("button")];
    enter(a);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    // The browser fires the leave and the enter together; React handles both in one batch.
    act(() => {
      a.dispatchEvent(new MouseEvent("mouseleave"));
      b.dispatchEvent(new MouseEvent("mouseenter"));
    });
    expect(tips()).toEqual(["Week 2"]);
  });
});
