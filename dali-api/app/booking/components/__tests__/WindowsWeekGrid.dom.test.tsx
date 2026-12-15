// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { WindowsWeekGrid, shortRange, type BusyWeek } from "~/booking/components/WindowsWeekGrid";
import type { BookingWindow } from "~/booking/lib/types";
import { HOUR_PX } from "~/calendar/lib/event-block";
import { bodyText, clickText, flush, mountPage } from "./harness";

const TZ = "America/New_York";
const busyWeek: BusyWeek = {
  startIso: "2026-12-06T00:00:00.000Z",
  busy: [{ start: "2026-12-08T19:00:00.000Z", end: "2026-12-08T20:00:00.000Z" }],
};
const tue1to4: BookingWindow = { dayOfWeek: 2, startMinute: 13 * 60, endMinute: 16 * 60 };

let latest: BookingWindow[] = [];
function Harness({ initial }: { initial: BookingWindow[] }) {
  const [windows, setWindows] = useState(initial);
  latest = windows;
  return (
    <WindowsWeekGrid
      windows={windows}
      onChange={(w) => {
        latest = w;
        setWindows(w);
      }}
      busyWeek={busyWeek}
      timezone={TZ}
    />
  );
}

const mount = (initial: BookingWindow[]) => mountPage(<Harness initial={initial} />);
const columns = () => [...document.body.querySelectorAll<HTMLElement>(".cursor-crosshair")];
const fire = (target: EventTarget, type: string, clientY: number) =>
  act(async () => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY, clientX: 0, button: 0 }));
  });
const windowButton = (label: string) =>
  document.body.querySelector<HTMLButtonElement>(`button[aria-label='${label}']`);

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("week grid of open windows", () => {
  it("shows next week's dates, each window and the busy times behind them", async () => {
    await mount([tue1to4]);
    expect(bodyText()).toMatch(/SUN.*6/);
    expect(bodyText()).toMatch(/SAT.*12/);
    expect(windowButton("Tuesday, 1:00 PM to 4:00 PM")).not.toBeNull();
    const busy = document.body.querySelectorAll<HTMLElement>("[data-busy]");
    expect(busy).toHaveLength(1);
    expect(busy[0].textContent).toBe("Busy");
    expect(busy[0].style.top).toBe(`${14 * HOUR_PX}px`);
    expect(columns()[2].contains(busy[0])).toBe(true);
  });

  it("fits the form column instead of holding the calendar's 640px minimum", async () => {
    await mount([]);
    const grid = document.body.querySelector("[data-testid='windows-week-grid']")!;
    expect(grid.querySelector(".min-w-\\[640px\\]")).toBeNull();
    expect(grid.querySelector(".min-w-0")).not.toBeNull();
  });

  it("opens scrolled to the morning", async () => {
    await mount([]);
    expect(document.body.querySelector<HTMLElement>("[data-testid='windows-week-grid']")!.scrollTop).toBe(8 * HOUR_PX);
  });

  it("adds a window by dragging down a day, snapped to 15 minutes", async () => {
    await mount([]);
    const wed = columns()[3];
    await fire(wed, "pointerdown", 10 * HOUR_PX + 3);
    await fire(window, "pointermove", 11.5 * HOUR_PX - 2);
    await fire(window, "pointerup", 11.5 * HOUR_PX - 2);
    expect(latest).toEqual([{ dayOfWeek: 3, startMinute: 600, endMinute: 690 }]);
  });

  it("merges a new window into one it overlaps on the same day", async () => {
    await mount([tue1to4]);
    await fire(columns()[2], "pointerdown", 15 * HOUR_PX);
    await fire(window, "pointermove", 17 * HOUR_PX);
    await fire(window, "pointerup", 17 * HOUR_PX);
    expect(latest).toEqual([{ dayOfWeek: 2, startMinute: 780, endMinute: 1020 }]);
  });

  it("selects a window on click without starting a new one", async () => {
    await mount([tue1to4]);
    act(() => windowButton("Tuesday, 1:00 PM to 4:00 PM")!.click());
    await flush();
    expect(bodyText()).toContain("Copy to other days");
    expect(bodyText()).toContain("1:00 PM to 4:00 PM");
    expect(latest).toEqual([tue1to4]);
  });

  it("removes the selected window", async () => {
    await mount([tue1to4, { dayOfWeek: 4, startMinute: 600, endMinute: 720 }]);
    act(() => windowButton("Tuesday, 1:00 PM to 4:00 PM")!.click());
    await flush();
    await clickText(document.body, "Remove");
    expect(latest).toEqual([{ dayOfWeek: 4, startMinute: 600, endMinute: 720 }]);
    expect(bodyText()).not.toContain("Copy to other days");
  });

  it("copies the selected window to other days and locks days it already covers", async () => {
    await mount([tue1to4, { dayOfWeek: 4, startMinute: 12 * 60, endMinute: 17 * 60 }]);
    act(() => windowButton("Tuesday, 1:00 PM to 4:00 PM")!.click());
    await flush();
    await clickText(document.body, "Copy to other days");
    const chip = (name: string) =>
      [...document.body.querySelectorAll<HTMLButtonElement>("[aria-label='Copy to'] button")].find((b) => b.textContent === name)!;
    expect(chip("Tue")).toBeUndefined();
    expect(chip("Thu").disabled).toBe(true);
    await clickText(document.body, "Fri");
    expect(latest).toContainEqual({ dayOfWeek: 5, startMinute: 780, endMinute: 960 });
    expect(chip("Fri").disabled).toBe(true);
  });

  it("resizes the selected window from its bottom edge", async () => {
    await mount([tue1to4]);
    act(() => windowButton("Tuesday, 1:00 PM to 4:00 PM")!.click());
    await flush();
    const handle = document.body.querySelector<HTMLElement>("[aria-label='Adjust end time']")!;
    await fire(handle, "pointerdown", 16 * HOUR_PX);
    await fire(window, "pointermove", 17.25 * HOUR_PX);
    await fire(window, "pointerup", 17.25 * HOUR_PX);
    expect(latest).toEqual([{ dayOfWeek: 2, startMinute: 780, endMinute: 1035 }]);
  });
});

describe("window labels", () => {
  it.each([
    [{ dayOfWeek: 1, startMinute: 780, endMinute: 960 }, "1 to 4 PM"],
    [{ dayOfWeek: 1, startMinute: 540, endMinute: 630 }, "9 to 10:30 AM"],
    [{ dayOfWeek: 1, startMinute: 600, endMinute: 720 }, "10 AM to 12 PM"],
    [{ dayOfWeek: 1, startMinute: 0, endMinute: 1440 }, "All day"],
    [{ dayOfWeek: 1, startMinute: 690, endMinute: 765 }, "11:30 AM to 12:45 PM"],
  ])("labels %j as %s", (w, label) => {
    expect(shortRange(w)).toBe(label);
  });

  it("shows the short label on the block and the full time to screen readers", async () => {
    await mount([tue1to4]);
    expect(windowButton("Tuesday, 1:00 PM to 4:00 PM")!.textContent).toBe("1 to 4 PM");
  });
});
