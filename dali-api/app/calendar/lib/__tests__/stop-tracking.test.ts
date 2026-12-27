import { describe, it, expect } from "vitest";
import {
  isTrackedMeeting,
  STOP_TRACKING_DESCRIPTION,
  STOP_TRACKING_LABEL,
  TRACKED_SAVES_TO_GOOGLE,
  trackedEditBlockedMessage,
  UNLINKED_SERIES_MESSAGE,
} from "~/calendar/lib/stop-tracking";

describe("stop tracking", () => {
  it("applies only to a Tracked meeting", () => {
    expect(isTrackedMeeting({ googleEventOrigin: "Tracked" })).toBe(true);
    expect(isTrackedMeeting({ googleEventOrigin: "Created" })).toBe(false);
    expect(isTrackedMeeting({ googleEventOrigin: null })).toBe(false);
    expect(isTrackedMeeting(undefined)).toBe(false);
  });

  it("uses the agreed copy, with no em dashes", () => {
    expect(STOP_TRACKING_LABEL).toBe("Stop tracking");
    expect(STOP_TRACKING_DESCRIPTION).toBe(
      "Stop tracking this meeting in DALI? The Google event stays on everyone's calendar. Notes and attendance stay in Drive.",
    );
    expect(STOP_TRACKING_DESCRIPTION).not.toContain("—");
  });

  it("names the calendar it is given and never a person for an event on it", () => {
    expect(trackedEditBlockedMessage({ general: "the Lab Calendar", organizer: "Ada Lovelace" })).toBe(
      "Time, title and guests come from the Lab Calendar.",
    );
  });

  it("names the organizer's calendar and tells the viewer to ask them", () => {
    expect(trackedEditBlockedMessage({ organizer: "Ada Lovelace" })).toBe(
      "Time, title and guests come from Ada Lovelace's Google Calendar. Ask Ada Lovelace to change them.",
    );
  });

  it("falls back to another calendar when the organizer is unknown", () => {
    const other = "Time, title and guests come from another Google Calendar.";
    expect(trackedEditBlockedMessage()).toBe(other);
    expect(trackedEditBlockedMessage({ organizer: "  " })).toBe(other);
    expect(trackedEditBlockedMessage({ organizer: null })).toBe(other);
  });

  it("uses copy with no em dashes", () => {
    for (const m of [
      trackedEditBlockedMessage({ general: "the lab calendar" }),
      trackedEditBlockedMessage({ organizer: "Ada" }),
      trackedEditBlockedMessage(),
      TRACKED_SAVES_TO_GOOGLE,
      UNLINKED_SERIES_MESSAGE,
    ]) {
      expect(m).not.toContain("\u2014");
    }
    expect(TRACKED_SAVES_TO_GOOGLE).toBe("Changes save to Google Calendar.");
  });
});
