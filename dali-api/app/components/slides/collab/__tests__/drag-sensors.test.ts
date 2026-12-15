import { describe, expect, it, vi } from "vitest";
import { PointerSensor } from "@dnd-kit/core";
import { NonTouchPointerSensor, TOUCH_DRAG } from "../drag-sensors";

const down = (pointerType: string, extra: Partial<PointerEvent> = {}) =>
  ({ nativeEvent: { pointerType, isPrimary: true, button: 0, ...extra } }) as never;

describe("slide drag sensors", () => {
  const handler = NonTouchPointerSensor.activators[0].handler;

  it("leaves touch to the touch sensor so a finger can scroll the slide list", () => {
    const onActivation = vi.fn();
    expect(handler(down("touch"), { onActivation } as never)).toBe(false);
    expect(onActivation).not.toHaveBeenCalled();
  });

  it("starts a mouse or pen drag exactly as the stock pointer sensor does", () => {
    for (const type of ["mouse", "pen"]) {
      const onActivation = vi.fn();
      expect(handler(down(type), { onActivation } as never)).toBe(true);
      expect(onActivation).toHaveBeenCalledTimes(1);
    }
    expect(handler(down("mouse", { button: 2 }), {} as never)).toBe(PointerSensor.activators[0].handler(down("mouse", { button: 2 }), {} as never));
  });

  it("needs a short hold before a touch drag starts", () => {
    expect(TOUCH_DRAG).toEqual({ delay: 200, tolerance: 8 });
  });
});
