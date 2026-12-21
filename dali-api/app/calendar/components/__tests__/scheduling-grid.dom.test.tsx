// @vitest-environment jsdom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { renderDom } from "~/test-utils/render";
import { availabilityTint } from "~/calendar/lib/event-block";
import { ScheduleWeekGrid } from "../scheduling";

const interval = (start: number, end: number) => ({
  startIso: new Date(2026, 5, 1, start).toISOString(),
  endIso: new Date(2026, 5, 1, end).toISOString(),
});
const users = ["Anika", "Tess", "Leo", "Sam"].map((firstName) => ({ id: firstName, firstName, lastName: "A", daliEmail: null }));

async function mount(response: object) {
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
