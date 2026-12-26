// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { renderDom } from "~/test-utils/render";
import { useCalendarView, type CalendarViewState } from "../use-calendar-view";

let state: CalendarViewState;
let search: string;

function Probe() {
  state = useCalendarView("America/New_York");
  search = useLocation().search;
  return null;
}

const open = (at: string) =>
  renderDom(createElement(MemoryRouter, { initialEntries: [`/calendar${at}`] }, createElement(Probe)));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("useCalendarView", () => {
  it.each([
    ["?view=day", "Fri, Dec 25", "Fri, Dec 25, 2026"],
    ["?view=week", "Dec 20 – 26", "Dec 20 – 26, 2026"],
    ["?view=month", "December 2026", "December 2026"],
    ["?view=agenda", "December 2026", "December 2026"],
  ])("names the dates in view for %s", (at, label, title) => {
    open(at);
    expect(state.rangeLabel).toBe(label);
    expect(state.rangeTitle).toBe(title);
    expect(state.onTodayNow).toBe(true);
  });

  it("drops what opened a form when the dates change", () => {
    open("?view=week&compose=meeting&invite=u1");
    act(() => state.changeView("month"));
    expect(search).toBe("?view=month");
  });

  it("knows when today is out of view, and comes back to it", () => {
    open("?view=week&anchor=2026-11-02");
    expect(state.onTodayNow).toBe(false);
    act(() => state.goToday());
    expect(state.onTodayNow).toBe(true);
    expect(search).toBe("?view=week");
  });
});
