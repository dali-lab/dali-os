// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { MemoryRouter } from "react-router";
import { click, renderDom } from "~/test-utils/render";

vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));

const { CalendarHeader } = await import("~/calendar/components/CalendarHeader");
const { ViewSwitcher } = await import("~/calendar/components/CalendarSidebar");
const { WeekGrid } = await import("~/calendar/components/WeekGrid");

describe("CalendarHeader", () => {
  it("puts the date, the tabs and the actions in one row, in that order", () => {
    const { container } = renderDom(
      createElement(
        MemoryRouter,
        null,
        createElement(CalendarHeader, {
          tabs: { open: "calendar", access: { canBookRooms: true, canLogTime: true } },
          nav: { step: "week", onStep: vi.fn(), onToday: vi.fn(), children: "Dec 20 – 26, 2026" },
          actions: createElement("button", null, "Add event"),
        }),
      ),
    );
    expect(container.children).toHaveLength(1);
    expect(container.textContent).toMatch(/Today.*Dec 20 – 26, 2026.*Calendar.*Rooms.*Timesheet.*Add event/);
  });
});

describe("ViewSwitcher", () => {
  it("offers month, week, day and agenda, and reports the one picked", () => {
    const onChangeView = vi.fn();
    const { container } = renderDom(createElement(ViewSwitcher, { view: "week", onChangeView }));
    const radios = [...container.querySelectorAll("[role='radio']")];
    expect(radios.map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([
      ["Month", "false"],
      ["Week", "true"],
      ["Day", "false"],
      ["Agenda", "false"],
    ]);
    act(() => click(radios[0]!));
    expect(onChangeView).toHaveBeenCalledWith("month");
  });
});

describe("WeekGrid header", () => {
  it("names each day and says the time zone in its corner", () => {
    const days = [{ dayOfWeek: 0, num: 20, dateUtc: new Date(Date.UTC(2026, 11, 20)) }];
    const { container } = renderDom(
      createElement(MemoryRouter, null, createElement(WeekGrid, { days, eventsByDay: {}, timezone: "America/New_York" })),
    );
    expect(container.textContent).toMatch(/^E[SD]T\s*Sun 20/);
  });
});
