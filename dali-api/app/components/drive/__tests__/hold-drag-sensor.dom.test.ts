// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SensorProps } from "@dnd-kit/core";
import { HoldThenMoveTouchSensor, HOLD_TO_ARM_MS } from "~/components/drive/hold-drag-sensor";
import { LONG_PRESS_MS } from "~/components/ui/floating/ContextMenu";

function touch(type: string, x: number, y: number, cancelable = true) {
  const ev = new Event(type, { bubbles: true, cancelable });
  const pts = type === "touchend" ? [] : [{ clientX: x, clientY: y }];
  Object.defineProperty(ev, "touches", { value: pts });
  Object.defineProperty(ev, "changedTouches", { value: [{ clientX: x, clientY: y }] });
  return ev;
}

let row: HTMLDivElement;
let props: SensorProps<object>;

function start() {
  row = document.createElement("div");
  document.body.appendChild(row);
  const down = touch("touchstart", 100, 100);
  Object.defineProperty(down, "target", { value: row });
  props = {
    active: "a",
    activeNode: {} as never,
    event: down,
    context: { current: {} as never },
    options: {},
    onAbort: vi.fn(),
    onPending: vi.fn(),
    onStart: vi.fn(),
    onCancel: vi.fn(),
    onMove: vi.fn(),
    onEnd: vi.fn(),
  };
  return new HoldThenMoveTouchSensor(props);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  row.remove();
});

describe("HoldThenMoveTouchSensor", () => {
  it("lets a quick swipe scroll: it cancels without starting a drag or blocking the move", () => {
    start();
    vi.advanceTimersByTime(50);
    const move = touch("touchmove", 100, 60);
    row.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
    expect(props.onStart).not.toHaveBeenCalled();
    expect(props.onCancel).toHaveBeenCalled();
  });

  it("starts a drag when the finger holds briefly and then moves, and takes over the move from scrolling", () => {
    start();
    vi.advanceTimersByTime(HOLD_TO_ARM_MS + 10);
    const move = touch("touchmove", 100, 140);
    row.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(true);
    expect(props.onStart).toHaveBeenCalledWith({ x: 100, y: 100 });
    expect(props.onMove).toHaveBeenCalledWith({ x: 100, y: 140 });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(props.onCancel).not.toHaveBeenCalled();
    row.dispatchEvent(touch("touchend", 100, 140));
    expect(props.onEnd).toHaveBeenCalled();
  });

  it("ignores jitter inside the slop while holding", () => {
    start();
    vi.advanceTimersByTime(HOLD_TO_ARM_MS + 10);
    row.dispatchEvent(touch("touchmove", 104, 103));
    expect(props.onStart).not.toHaveBeenCalled();
    expect(props.onCancel).not.toHaveBeenCalled();
  });

  it("gives a still hold to the long-press menu: no drag ever starts, even if the finger moves afterwards", () => {
    start();
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(props.onStart).not.toHaveBeenCalled();
    expect(props.onCancel).toHaveBeenCalledTimes(1);
    const move = touch("touchmove", 100, 160);
    row.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
    expect(props.onStart).not.toHaveBeenCalled();
  });

  it("treats a tap as no drag", () => {
    start();
    row.dispatchEvent(touch("touchend", 100, 100));
    expect(props.onAbort).toHaveBeenCalledWith("a");
    expect(props.onEnd).toHaveBeenCalled();
    expect(props.onStart).not.toHaveBeenCalled();
  });

  it("only claims single-finger touches", () => {
    const handler = HoldThenMoveTouchSensor.activators[0].handler as (e: { nativeEvent: { touches: unknown[] } }) => boolean;
    expect(handler({ nativeEvent: { touches: [{}] } })).toBe(true);
    expect(handler({ nativeEvent: { touches: [{}, {}] } })).toBe(false);
  });
});
