// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { MemoryRouter } from "react-router";
import { click, renderDom } from "~/test-utils/render";
import { CalendarTabs, type CalendarTab } from "~/calendar/components/CalendarTabs";
import { DateNav } from "~/calendar/components/DateNav";

const MEMBER = { canBookRooms: true, canLogTime: true };

function tabs(at: string, open: CalendarTab, props: Partial<Parameters<typeof CalendarTabs>[0]> = {}) {
  const { container } = renderDom(
    createElement(MemoryRouter, { initialEntries: [at] }, createElement(CalendarTabs, { open, access: MEMBER, ...props })),
  );
  const links = [...container.querySelectorAll("a")].map((a) => [
    a.textContent || a.getAttribute("aria-label"),
    a.getAttribute("href"),
  ]);
  return { container, links };
}

describe("CalendarTabs", () => {
  it("keeps the dates in view between Calendar and Timesheet, and leaves them behind for Rooms", () => {
    expect(tabs("/calendar?view=day&anchor=2026-12-25&settings=hours", "calendar").links).toEqual([
      ["Calendar", "/calendar?view=day&anchor=2026-12-25"],
      ["Timesheet", "/calendar?view=day&anchor=2026-12-25&tab=timesheet"],
      ["Rooms", "/calendar/rooms"],
      ["Calendar settings", "/calendar?view=day&anchor=2026-12-25&settings=calendars"],
    ]);
  });

  it("opens settings over the timesheet without leaving it", () => {
    expect(tabs("/calendar?tab=timesheet", "timesheet").links.at(-1)).toEqual([
      "Calendar settings",
      "/calendar?tab=timesheet&settings=calendars",
    ]);
  });

  it("leaves behind what opened a form or named a result once", () => {
    const { links } = tabs("/calendar?view=week&compose=meeting&invite=u1&project=p1&calendar_linked=1", "calendar");
    expect(links[0]).toEqual(["Calendar", "/calendar?view=week"]);
    expect(links.at(-1)).toEqual(["Calendar settings", "/calendar?view=week&settings=calendars"]);
  });

  it("does not carry the day being booked into the calendar", () => {
    expect(tabs("/calendar/rooms?date=2026-12-30", "rooms").links[0]).toEqual(["Calendar", "/calendar"]);
  });

  it("leaves out what a non-member can't open, and stays in the portal", () => {
    const { links } = tabs("/portal/calendar", "calendar", {
      access: { canBookRooms: false, canLogTime: false },
      home: "/portal/calendar",
    });
    expect(links).toEqual([
      ["Calendar", "/portal/calendar"],
      ["Calendar settings", "/portal/calendar?settings=calendars"],
    ]);
  });

  it("marks the open tab", () => {
    const { container } = tabs("/calendar/rooms", "rooms");
    expect(container.querySelector("[aria-current='page']")?.textContent).toBe("Rooms");
  });
});

describe("DateNav", () => {
  it("names its arrows by what they move, and moves by them", () => {
    const onStep = vi.fn();
    const onToday = vi.fn();
    const { container } = renderDom(createElement(DateNav, { step: "week", onStep, onToday, children: null }));
    act(() => click(container.querySelector("[aria-label='Previous week']")!));
    act(() => click(container.querySelector("[aria-label='Next week']")!));
    expect(onStep.mock.calls).toEqual([[-1], [1]]);
    act(() => click([...container.querySelectorAll("button")].find((b) => b.textContent === "Today")!));
    expect(onToday).toHaveBeenCalledOnce();
  });
});
