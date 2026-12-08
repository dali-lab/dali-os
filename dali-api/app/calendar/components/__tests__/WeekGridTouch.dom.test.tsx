// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { renderDom } from "~/test-utils/render";

vi.mock("react-router", () => ({
  Link: "a",
  useFetcher: () => ({ state: "idle", data: undefined, submit: vi.fn(), Form: "form" }),
  useRevalidator: () => ({ revalidate: vi.fn(), state: "idle" }),
  useNavigate: () => vi.fn(),
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));

const { WeekGrid, WeekGridEvent } = await import("~/calendar/components/WeekGrid");
const { HOUR_PX } = await import("~/calendar/lib/event-block");

type Pointer = { pointerType?: string; clientY?: number; clientX?: number; pointerId?: number };

function fire(target: EventTarget, type: string, { pointerType = "mouse", clientY = 0, clientX = 0, pointerId = 1 }: Pointer = {}) {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button: 0 });
  Object.defineProperty(ev, "pointerType", { value: pointerType });
  Object.defineProperty(ev, "pointerId", { value: pointerId });
  act(() => {
    target.dispatchEvent(ev);
  });
  return ev;
}

const days = [{ dayOfWeek: 1, num: 7, dateUtc: new Date(Date.UTC(2026, 11, 7)) }];

function renderGrid(props: Record<string, unknown> = {}) {
  const onDayPointerSelect = vi.fn();
  const view = renderDom(createElement(WeekGrid, { days, eventsByDay: {}, onDayPointerSelect, ...props }));
  const column = view.container.querySelector<HTMLDivElement>(".cursor-crosshair")!;
  return { ...view, column, onDayPointerSelect };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("WeekGrid drag-to-create on touch", () => {
  it("leaves native scrolling on for the day column", () => {
    const { column } = renderGrid();
    expect(column.className).not.toContain("dnd-touch-handle");
  });

  it("does not create on a quick tap", () => {
    const { column, onDayPointerSelect } = renderGrid();
    fire(column, "pointerdown", { pointerType: "touch", clientY: HOUR_PX * 9 });
    fire(window, "pointerup", { pointerType: "touch", clientY: HOUR_PX * 9 });
    act(() => vi.advanceTimersByTime(1000));
    expect(onDayPointerSelect).not.toHaveBeenCalled();
  });

  it("does not create on a swipe, even if it lifts after the long-press delay", () => {
    const { column, onDayPointerSelect } = renderGrid();
    fire(column, "pointerdown", { pointerType: "touch", clientY: HOUR_PX * 9 });
    fire(window, "pointermove", { pointerType: "touch", clientY: HOUR_PX * 9 - 30 });
    act(() => vi.advanceTimersByTime(1000));
    fire(window, "pointerup", { pointerType: "touch", clientY: HOUR_PX * 8 });
    expect(onDayPointerSelect).not.toHaveBeenCalled();
  });

  it("does not create when the browser takes over the gesture to scroll", () => {
    const { column, onDayPointerSelect } = renderGrid();
    fire(column, "pointerdown", { pointerType: "touch", clientY: HOUR_PX * 9 });
    fire(window, "pointercancel", { pointerType: "touch" });
    act(() => vi.advanceTimersByTime(1000));
    fire(window, "pointerup", { pointerType: "touch", clientY: HOUR_PX * 9 });
    expect(onDayPointerSelect).not.toHaveBeenCalled();
  });

  it("starts a selection after a long press and commits the dragged range", () => {
    const { column, onDayPointerSelect } = renderGrid();
    fire(column, "pointerdown", { pointerType: "touch", clientY: HOUR_PX * 9 });
    act(() => vi.advanceTimersByTime(450));
    fire(window, "pointermove", { pointerType: "touch", clientY: HOUR_PX * 11 });
    fire(window, "pointerup", { pointerType: "touch", clientY: HOUR_PX * 11 });
    expect(onDayPointerSelect).toHaveBeenCalledTimes(1);
    expect(onDayPointerSelect.mock.calls[0]!.slice(0, 3)).toEqual([0, 9, 11]);
  });

  it("holds the page still while a long-press drag is under way", () => {
    const { column, container } = renderGrid();
    fire(column, "pointerdown", { pointerType: "touch", clientY: HOUR_PX * 9 });
    const early = new Event("touchmove", { bubbles: true, cancelable: true });
    act(() => {
      column.dispatchEvent(early);
    });
    expect(early.defaultPrevented).toBe(false);
    act(() => vi.advanceTimersByTime(450));
    const during = new Event("touchmove", { bubbles: true, cancelable: true });
    act(() => {
      column.dispatchEvent(during);
    });
    expect(during.defaultPrevented).toBe(true);
    expect(container).toBeTruthy();
  });

  it("drops a long-press selection on pointercancel without committing", () => {
    const { column, onDayPointerSelect } = renderGrid();
    fire(column, "pointerdown", { pointerType: "touch", clientY: HOUR_PX * 9 });
    act(() => vi.advanceTimersByTime(450));
    fire(window, "pointercancel", { pointerType: "touch" });
    fire(window, "pointerup", { pointerType: "touch", clientY: HOUR_PX * 9 });
    expect(onDayPointerSelect).not.toHaveBeenCalled();
  });
});

describe("WeekGrid drag-to-create with a mouse", () => {
  it("still commits on a plain click, with no delay", () => {
    const { column, onDayPointerSelect } = renderGrid();
    const down = fire(column, "pointerdown", { clientY: HOUR_PX * 9 });
    expect(down.defaultPrevented).toBe(true);
    fire(window, "pointerup", { clientY: HOUR_PX * 9 });
    expect(onDayPointerSelect).toHaveBeenCalledTimes(1);
    expect(onDayPointerSelect.mock.calls[0]!.slice(0, 2)).toEqual([0, 9]);
  });

  it("commits a dragged range", () => {
    const { column, onDayPointerSelect } = renderGrid();
    fire(column, "pointerdown", { clientY: HOUR_PX * 9 });
    fire(window, "pointermove", { clientY: HOUR_PX * 12 });
    fire(window, "pointerup", { clientY: HOUR_PX * 12 });
    expect(onDayPointerSelect.mock.calls[0]!.slice(0, 3)).toEqual([0, 9, 12]);
  });
});

describe("WeekGrid selection handles", () => {
  it("stops resizing the selection on pointercancel", () => {
    const onSelectionResize = vi.fn();
    const { container } = renderGrid({
      selection: { dayIdx: 0, startHour: 9, endHour: 10 },
      onSelectionResize,
    });
    const handle = container.querySelector<HTMLElement>(".cursor-ns-resize")!;
    fire(handle, "pointerdown", { clientY: HOUR_PX * 9 });
    fire(window, "pointercancel", {});
    fire(window, "pointermove", { clientY: HOUR_PX * 7 });
    expect(onSelectionResize).not.toHaveBeenCalled();
  });

  it("stops moving the selection on pointercancel", () => {
    const onSelectionResize = vi.fn();
    const { container } = renderGrid({
      selection: { dayIdx: 0, startHour: 9, endHour: 10 },
      onSelectionResize,
    });
    const body = container.querySelector<HTMLElement>(".cursor-grab")!;
    fire(body, "pointerdown", { clientY: HOUR_PX * 9.5 });
    fire(window, "pointercancel", {});
    fire(window, "pointermove", { clientY: HOUR_PX * 12 });
    expect(onSelectionResize).not.toHaveBeenCalled();
  });
});

describe("WeekGridEvent move on pointercancel", () => {
  it("does not commit a move when the browser cancels the gesture", () => {
    Object.defineProperty(HTMLElement.prototype, "offsetParent", {
      configurable: true,
      get() {
        return (this as HTMLElement).parentElement;
      },
    });
    try {
      const onMoveResize = vi.fn();
      const { container } = renderDom(
        createElement("div", null, createElement(WeekGridEvent, {
          e: { startHour: 10, duration: 1, label: "Logged", className: "bg-os-accent", onMoveResize },
        })),
      );
      const body = container.querySelector("[role='button']")!;
      fire(body, "pointerdown", { pointerType: "touch", clientY: HOUR_PX * 10 });
      fire(window, "pointermove", { pointerType: "touch", clientY: HOUR_PX * 10 + 20 });
      fire(window, "pointercancel", { pointerType: "touch" });
      fire(window, "pointerup", { pointerType: "touch", clientY: HOUR_PX * 12 });
      expect(onMoveResize).not.toHaveBeenCalled();
    } finally {
      delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent;
    }
  });
});
