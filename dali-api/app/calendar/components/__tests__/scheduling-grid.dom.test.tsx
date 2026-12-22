// @vitest-environment jsdom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { renderDom } from "~/test-utils/render";
import { availabilityTint, HOUR_PX } from "~/calendar/lib/event-block";
import { ScheduleWeekGrid } from "../scheduling";

const interval = (start: number, end: number) => ({
  startIso: new Date(2026, 5, 1, start).toISOString(),
  endIso: new Date(2026, 5, 1, end).toISOString(),
});
const users = ["Anika", "Tess", "Leo", "Sam"].map((firstName) => ({ id: firstName, firstName, lastName: "A", daliEmail: null }));

async function mount(response: object, onSelectRange?: (start: string, end: string) => void) {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => response }));
  const { container } = renderDom(
    <MemoryRouter>
      <ScheduleWeekGrid
        participantIds={users.map((u) => u.id)}
        users={users}
        workingHours={[]}
        workingHoursEnabled={false}
        weekStartIso="2026-06-01T00:00:00Z"
        weekEndIso="2026-06-08T00:00:00Z"
        timezone="UTC"
        durationMinutes={30}
        onSelectRange={onSelectRange}
      />
    </MemoryRouter>,
  );
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return container;
}

afterEach(() => vi.unstubAllGlobals());

it("uses a distinct maximum green for unanimous availability", () => {
  expect(availabilityTint(0)).not.toBe(availabilityTint(0.5));
  expect(availabilityTint(0.99)).not.toBe(availabilityTint(1));
  expect(availabilityTint(2)).toBe(availabilityTint(1));
});

it("shows known counts and distinguishes busy, outside hours and unknown on the day inspector", async () => {
  const el = await mount({
    days: [],
    perUser: users.map((user, i) => ({
      userId: user.id, hasCalendar: i !== 3, calendarError: false,
      free: i === 1 ? [] : i === 2 ? [interval(11, 14)] : [interval(9, 14)],
      working: [interval(i === 2 ? 11 : 8, 17)],
    })),
  });
  expect(el.textContent).toContain("3/3 free");
  expect(el.textContent).toContain("1 unknown");
  const slider = el.querySelector('[aria-label="Mon availability"]')!;
  const description = slider.getAttribute("aria-valuetext")!;
  expect(description).toContain("1/3 free");
  expect(description).toContain("Free Anika");
  expect(description).toContain("Busy Tess");
  expect(description).toContain("Outside working hours Leo");
  expect(description).toContain("Unknown Sam");
  act(() => { slider.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true })); });
  expect(slider.getAttribute("aria-valuenow")).toBe("40");
  expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("10:00 AM");
});

it("keeps partner data aggregate-only", async () => {
  const el = await mount({ days: [] });
  expect(el.querySelector('[role="slider"]')).toBeNull();
  expect(el.textContent).not.toContain("Anika");
  expect(el.textContent).not.toContain("No calendar");
});

it("lets you move the meeting across days without ranking slots or dragging", async () => {
  const choose = vi.fn();
  const el = await mount({
    days: [],
    perUser: users.map(({ id }) => ({
      userId: id, hasCalendar: true, calendarError: false,
      free: [interval(9, 14)], working: [interval(8, 17)],
    })),
  }, choose);
  expect(el.textContent).not.toContain("Best times");
  const mon = el.querySelector('[aria-label="Mon availability"]')!;
  const tue = el.querySelector('[aria-label="Tue availability"]')!;
  const key = (day: Element, key: string) => act(() => {
    day.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
  key(mon, "ArrowDown");
  expect(choose).not.toHaveBeenCalled();
  key(mon, "Enter");
  expect(choose).toHaveBeenLastCalledWith("2026-06-01T09:15", "2026-06-01T09:45");
  key(tue, " ");
  expect(choose).toHaveBeenLastCalledWith("2026-06-02T09:00", "2026-06-02T09:30");
  const pointer = (type: string, clientY: number) => act(() => {
    mon.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY }));
  });
  pointer("pointerdown", 100);
  pointer("click", 150);
  expect(choose).toHaveBeenCalledTimes(2);
  pointer("pointerdown", 0);
  pointer("click", 0);
  expect(choose).toHaveBeenLastCalledWith("2026-06-01T00:00", "2026-06-01T00:30");
});

it("previews mouse ranges before committing once and leaves touch scrolling alone", async () => {
  const choose = vi.fn();
  const el = await mount({
    days: [],
    perUser: users.map(({ id }) => ({
      userId: id, hasCalendar: true, calendarError: false,
      free: [interval(9, 14)], working: [interval(8, 17)],
    })),
  }, choose);
  const mon = el.querySelector('[aria-label="Mon availability"]')!;
  const pointer = (type: string, hour: number, pointerType = "mouse") => act(() => {
    const event = new MouseEvent(type, {
      bubbles: true, clientY: Math.round(hour * HOUR_PX), buttons: type === "pointerup" ? 0 : 1,
    });
    Object.defineProperties(event, { pointerType: { value: pointerType }, pointerId: { value: 1 } });
    mon.dispatchEvent(event);
  });
  pointer("pointerdown", 9);
  pointer("pointermove", 10.25);
  expect(document.querySelector('[role="status"]')?.textContent).toContain("9:00 AM – 10:15 AM");
  expect(choose).not.toHaveBeenCalled();
  pointer("pointerup", 10.25);
  pointer("click", 10.25);
  expect(choose).toHaveBeenCalledTimes(1);
  expect(choose).toHaveBeenLastCalledWith("2026-06-01T09:00", "2026-06-01T10:15");
  pointer("pointerdown", 12);
  pointer("pointermove", 11.5);
  pointer("pointerup", 11.5);
  expect(choose).toHaveBeenLastCalledWith("2026-06-01T11:30", "2026-06-01T12:00");
  pointer("pointerdown", 11);
  pointer("pointermove", 13);
  act(() => { mon.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  pointer("pointerup", 13);
  pointer("pointerdown", 10, "touch");
  pointer("pointermove", 11, "touch");
  pointer("pointercancel", 11, "touch");
  expect(choose).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="status"]')).toBeNull();
});
