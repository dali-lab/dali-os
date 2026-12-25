import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AgendaView } from "~/calendar/components/AgendaView";
import type { EventBlock } from "~/calendar/lib/types";

const days = [0, 1, 2].map((i) => ({ dayOfWeek: i + 1, num: 26 + i, dateUtc: new Date(Date.UTC(2026, 9, 26 + i)) }));

const render = (eventsByDay: Record<number, EventBlock[]>) =>
  renderToStaticMarkup(
    <AgendaView days={days} eventsByDay={eventsByDay} timezone="America/New_York" onSelectDay={vi.fn()} />,
  );

describe("AgendaView empty range", () => {
  it.each<Record<number, EventBlock[]>>([{}, { 0: [], 2: [] }])("says so when no day has an event", (events) => {
    expect(render(events)).toContain("Nothing scheduled");
  });
});
