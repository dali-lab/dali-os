import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NoAttendanceEventsState, NoAttendanceMatchState } from "./AttendanceEmptyStates";

describe("attendance empty states", () => {
  it("draws the day-check art when there are no events", () => {
    const html = renderToStaticMarkup(<NoAttendanceEventsState />);
    expect(html).toContain('data-empty-state-art="day-check"');
    expect(html).toContain("No attendance events yet");
  });

  it("draws the search art when a search matches nothing", () => {
    const html = renderToStaticMarkup(<NoAttendanceMatchState />);
    expect(html).toContain('data-empty-state-art="search"');
    expect(html).toContain("No events match this search");
  });
});
