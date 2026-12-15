// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { MemoryRouter } from "react-router";
import { renderDom } from "~/test-utils/render";
import { MonthCalendarPanel, type MonthDayDTO, type MonthEvent } from "~/components/MonthCalendarPanel";

const days: MonthDayDTO[] = Array.from({ length: 7 }, (_, i) => ({
  num: i + 1,
  key: `2026-10-0${i + 1}`,
  isToday: false,
  inMonth: true,
}));

const events: MonthEvent[] = [
  { id: "e1", kind: "meeting", dayIdx: 2, label: "Sync", startAt: "2026-10-03T15:00:00.000Z", allDay: false, href: "/documents/n1" },
];

describe("MonthCalendarPanel", () => {
  it("titles a meeting chip with its note link and no dash", () => {
    const { container } = renderDom(
      <MemoryRouter>
        <MonthCalendarPanel days={days} events={events} monthOffset={0} monthLabel="October 2026" timeZone="UTC" sourceLabel="Lab feed" />
      </MemoryRouter>,
    );

    const link = container.querySelector('a[href="/documents/n1"]')!;

    expect(link.getAttribute("title")).toMatch(/, open notes$/);
    expect(link.getAttribute("title")).not.toContain("—");
  });

  it("shows the source label it is given", () => {
    const { container } = renderDom(
      <MemoryRouter>
        <MonthCalendarPanel days={days} events={events} monthOffset={0} monthLabel="October 2026" timeZone="UTC" sourceLabel="Lab feed" />
      </MemoryRouter>,
    );

    expect(container.textContent).toContain("Lab feed");
    expect(container.textContent).not.toContain("General Calendar");
  });
});
