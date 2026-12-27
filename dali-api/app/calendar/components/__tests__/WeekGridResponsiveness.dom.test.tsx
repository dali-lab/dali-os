// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, Profiler } from "react";
import { renderDom } from "~/test-utils/render";

vi.mock("react-router", () => ({
  Link: "a",
  useFetcher: () => ({ state: "idle", data: undefined, submit: vi.fn(), Form: "form" }),
  useRevalidator: () => ({ revalidate: vi.fn(), state: "idle" }),
  useNavigate: () => vi.fn(),
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));

const { WeekGrid, useRefreshOnFocus, REFRESH_ON_FOCUS_MIN_MS } = await import("~/calendar/components/WeekGrid");
const { HOUR_PX } = await import("~/calendar/lib/event-block");

const days = [{ dayOfWeek: 1, num: 7, dateUtc: new Date(Date.UTC(2026, 11, 7)) }];

function fire(target: EventTarget, type: string, clientY: number) {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientY, button: 0 });
  Object.defineProperty(ev, "pointerType", { value: "mouse" });
  Object.defineProperty(ev, "pointerId", { value: 1 });
  act(() => {
    target.dispatchEvent(ev);
  });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("WeekGrid drag-to-create", () => {
  it("re-renders only when the pointer crosses into another slot", () => {
    let commits = 0;
    const onDayPointerSelect = vi.fn();
    const view = renderDom(
      createElement(
        Profiler,
        { id: "grid", onRender: () => void commits++ },
        createElement(WeekGrid, { days, eventsByDay: {}, onDayPointerSelect }),
      ),
    );
    const column = view.container.querySelector<HTMLDivElement>(".cursor-crosshair")!;
    fire(column, "pointerdown", HOUR_PX * 9);
    fire(window, "pointermove", HOUR_PX * 10);
    fire(window, "pointermove", HOUR_PX * 10 + 1);
    const settled = commits;
    for (let px = 2; px <= 6; px++) fire(window, "pointermove", HOUR_PX * 10 + px);
    expect(commits).toBe(settled);
    fire(window, "pointermove", HOUR_PX * 11);
    expect(commits).toBeGreaterThan(settled);
    fire(window, "pointerup", HOUR_PX * 11);
    expect(onDayPointerSelect.mock.calls[0]!.slice(0, 3)).toEqual([0, 9, 11]);
  });

  it("does not stream an unchanged range up while a selection edge is dragged", () => {
    const onSelectionResize = vi.fn();
    const view = renderDom(
      createElement(WeekGrid, {
        days,
        eventsByDay: {},
        onDayPointerSelect: vi.fn(),
        selection: { dayIdx: 0, startHour: 9, endHour: 10 },
        onSelectionResize,
      }),
    );
    const handle = view.container.querySelector<HTMLElement>("[aria-label='Adjust end time']")!;
    fire(handle, "pointerdown", HOUR_PX * 10);
    for (let px = 1; px <= 3; px++) fire(window, "pointermove", HOUR_PX * 10 + px);
    expect(onSelectionResize).not.toHaveBeenCalled();
    fire(window, "pointermove", HOUR_PX * 11);
    expect(onSelectionResize).toHaveBeenCalledWith(9, 11);
  });
});

describe("WeekGrid on a phone", () => {
  const scroller = (props: object) => {
    const view = renderDom(createElement(WeekGrid, { days, eventsByDay: {}, fillAndScroll: true, ...props }));
    return { view, el: view.container.querySelector<HTMLElement>("[data-week-grid] .isolate.select-none")! };
  };

  it("opens the day view at 6 AM in its own scroller, so earlier hours are a scroll away", () => {
    const { el } = scroller({ fitWidth: true });
    expect(el.scrollTop).toBe(HOUR_PX * 6);
    expect(el.className).toContain("max-md:overflow-y-auto");
  });

  it("still opens there when the page only finds out it is a phone after loading, and stays where it is scrolled", () => {
    const { view, el } = scroller({ fitWidth: false });
    const phone = (dayNum: number) =>
      createElement(WeekGrid, { days: [{ ...days[0]!, num: dayNum }], eventsByDay: {}, fillAndScroll: true, fitWidth: true });
    view.rerender(phone(7));
    expect(el.scrollTop).toBe(HOUR_PX * 6);
    el.scrollTop = HOUR_PX * 2;
    view.rerender(phone(8));
    expect(el.scrollTop).toBe(HOUR_PX * 2);
  });

  it("leaves the week view's scrolling alone", () => {
    expect(scroller({ fitWidth: false }).el.className).not.toContain("max-md:overflow-y-auto");
  });
});

describe("useRefreshOnFocus", () => {
  function mount() {
    const refresh = vi.fn();
    function Probe() {
      useRefreshOnFocus(refresh);
      return null;
    }
    renderDom(createElement(Probe));
    return refresh;
  }
  const returnToTab = () =>
    act(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });

  it("refreshes once when the tab comes back, not once per event", () => {
    const refresh = mount();
    act(() => vi.advanceTimersByTime(REFRESH_ON_FOCUS_MIN_MS));
    returnToTab();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("skips a refresh when the screen was loaded moments ago", () => {
    const refresh = mount();
    returnToTab();
    act(() => vi.advanceTimersByTime(REFRESH_ON_FOCUS_MIN_MS - 1000));
    returnToTab();
    expect(refresh).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    returnToTab();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("WeekGrid stacking", () => {
  it("keeps the hour axis's z-index inside the grid so page chrome stays on top of the scroller", () => {
    const view = renderDom(createElement(WeekGrid, { days, eventsByDay: {}, fillAndScroll: true }));
    const axis = view.container.querySelector<HTMLElement>(".sticky.left-0.w-14.flex-col")!;
    expect(axis.className).toContain("z-[5]");
    expect(axis.parentElement!.classList.contains("isolate")).toBe(true);
  });
});

describe("WeekGrid selection", () => {
  const sel = { dayIdx: 0, startHour: 9, endHour: 10 };

  it("draws a new selection with the accent border and accent handles", () => {
    const view = renderDom(createElement(WeekGrid, { days, eventsByDay: {}, selection: sel, onSelectionResize: vi.fn() }));
    expect(view.container.querySelector('[data-testid="grid-selection"]')!.className).toContain("border-os-accent-ink");
    for (const h of view.container.querySelectorAll<HTMLElement>('[data-testid="grid-selection-handle"]')) {
      expect(h.className).toContain("bg-os-accent");
    }
  });

  it("drops the accent border and paints the handles in the entry's colour when editing an entry", () => {
    const view = renderDom(
      createElement(WeekGrid, { days, eventsByDay: {}, selection: { ...sel, color: "#FFD461" }, onSelectionResize: vi.fn() }),
    );
    const box = view.container.querySelector('[data-testid="grid-selection"]')!;
    expect(box.className).not.toContain("border-os-accent-ink");
    expect(box.className).not.toContain("bg-os-accent");
    const handles = view.container.querySelectorAll<HTMLElement>('[data-testid="grid-selection-handle"]');
    expect(handles).toHaveLength(2);
    for (const h of handles) {
      expect(h.className).not.toContain("bg-os-accent");
      expect(h.style.backgroundColor).toBe("rgb(255, 212, 97)");
    }
  });
});
