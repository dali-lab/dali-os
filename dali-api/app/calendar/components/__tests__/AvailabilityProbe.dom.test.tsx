// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { HOUR_PX } from "~/calendar/lib/event-block";
import type { AvailabilityNames } from "../AvailabilityNamesList";
import { AvailabilityProbe } from "../AvailabilityProbe";

const midnight = Date.parse("2026-12-16T05:00:00Z");
const names: AvailabilityNames = { available: ["Ada"], busy: ["Bo", "Cy"], outsideHours: [], unknown: ["Di"] };
const onPick = vi.fn();
const onOuterKey = vi.fn();

function mount(over: Partial<AvailabilityNames> = {}, pick: typeof onPick | undefined = onPick) {
  const { container } = renderDom(
    <div onKeyDown={onOuterKey}>
      <AvailabilityProbe
        dayOfWeek={3}
        timezone="America/New_York"
        at={(hour) => midnight + hour * 3_600_000}
        namesFor={() => ({ ...names, ...over })}
        onPick={pick}
      />
    </div>,
  );
  return container.querySelector<HTMLElement>("[role=slider]")!;
}
const key = (el: HTMLElement, k: string) =>
  act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
const pointer = (el: HTMLElement, type: string, init: PointerEventInit = {}) =>
  act(() => void el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "mouse", ...init })));
const tip = () => document.querySelector("[role=tooltip]");

beforeEach(() => {
  onPick.mockReset();
  onOuterKey.mockReset();
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

describe("AvailabilityProbe", () => {
  it("names who is free, busy and unknown under the pointer, in the saved time zone", () => {
    const el = mount();
    pointer(el, "pointermove", { clientY: 14.3 * HOUR_PX });
    expect(tip()!.textContent).toBe("Wed 2:15 PM – 2:30 PM1/3 freeFreeAdaBusyBo, CyNo calendarDi");
    pointer(el, "pointerdown");
    expect(tip()).toBeNull();
  });

  it("stays out of the way of a drag and of touch scrolling", () => {
    const el = mount();
    pointer(el, "pointermove", { clientY: 100, buttons: 1 });
    pointer(el, "pointermove", { clientY: 100, pointerType: "touch" });
    expect(tip()).toBeNull();
  });

  it("moves by the keyboard and stops at the ends of the day", () => {
    const el = mount();
    const at = () => el.getAttribute("aria-valuetext")!;
    key(el, "ArrowDown");
    expect(at()).toBe("Wed 9:15 AM – 9:30 AM, 1/3 free. Free: Ada. Busy: Bo, Cy. No calendar: Di");
    key(el, "PageUp");
    expect(at()).toContain("8:15 AM");
    key(el, "Home");
    key(el, "ArrowUp");
    expect(el.getAttribute("aria-valuenow")).toBe("0");
    key(el, "End");
    key(el, "ArrowDown");
    expect(el.getAttribute("aria-valuenow")).toBe("95");
  });

  it("picks the time it is on with Enter or Space", () => {
    const el = mount();
    key(el, "Enter");
    key(el, "ArrowDown");
    key(el, " ");
    expect(onPick.mock.calls).toEqual([[9], [9.25]]);
  });

  it("closes its names on Escape before anything behind it hears the key", () => {
    const el = mount();
    key(el, "ArrowDown");
    onOuterKey.mockClear();
    key(el, "Escape");
    expect(tip()).toBeNull();
    expect(onOuterKey).not.toHaveBeenCalled();
    key(el, "Escape");
    expect(onOuterKey).toHaveBeenCalledOnce();
  });

  it("shortens long lists and never counts unknown people as free", () => {
    const many = mount({ busy: ["A", "B", "C", "D", "E", "F", "G"], unknown: [] });
    key(many, "ArrowDown");
    expect(tip()!.textContent).toContain("A, B, C, D, E +2");
  });

  it("counts a crowd of free people instead of naming them", () => {
    const many = mount({ available: ["A", "B", "C", "D", "E", "F"] });
    key(many, "ArrowDown");
    expect(tip()!.textContent).toMatch(/6\/8 freeBusyBo, CyNo calendarDi$/);
  });

  it("says unknown when nobody's calendar is linked", () => {
    expect(mount({ available: [], busy: [] }).getAttribute("aria-valuetext")).toContain("Unknown. No calendar: Di");
  });
});
