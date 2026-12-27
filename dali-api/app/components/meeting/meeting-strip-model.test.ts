import { describe, expect, it, vi } from "vitest";
import { meetingPlaceLabel, meetingSubtitle } from "./meeting-strip-model";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

describe("meeting strip model", () => {
  it("prefers room names over free-text location", () => {
    expect(meetingPlaceLabel({ roomNames: ["Studio A", "Studio B"], location: "Hall" })).toBe("Studio A, Studio B");
    expect(meetingPlaceLabel({ roomNames: [], location: " Hall " })).toBe("Hall");
    expect(meetingPlaceLabel({ roomNames: [], location: null })).toBeNull();
  });

  it("reads time and room before, and time and recorded length after", () => {
    const startIso = "2026-11-05T15:00:00.000Z";
    expect(meetingSubtitle({ startIso, place: "Studio A", recordedMinutes: null })).toBe("Thu, Nov 5, 10:00 AM · Studio A");
    expect(meetingSubtitle({ startIso, place: "Studio A", recordedMinutes: 42 })).toBe("Thu, Nov 5, 10:00 AM · Recorded 42 min");
    expect(meetingSubtitle({ startIso, place: null, recordedMinutes: null })).toBe("Thu, Nov 5, 10:00 AM");
  });
});
