import { describe, expect, it } from "vitest";
import { draftFromData, settingsRequestBody } from "../SprintSettingsPopover";
import { nextSprintAfter, sprintCaption, sprintSettingsFooter, type FlatSprint } from "../sprints";

const DAY = 86_400_000;
const s = (n: number, startsOn: number): FlatSprint => ({
  number: n, startsOn, endsOn: startsOn + 6 * DAY, dueDefault: startsOn + 6 * DAY, termId: "t", termCode: "26F",
});

describe("sprint settings", () => {
  it("builds the request body the settings route expects", () => {
    expect(settingsRequestBody({ anchor: "Monday", weekday: 3, meetingId: "m" })).toEqual({ anchor: "Monday" });
    expect(settingsRequestBody({ anchor: "Weekday", weekday: 3, meetingId: "m" })).toEqual({ anchor: "Weekday", weekday: 3 });
    expect(settingsRequestBody({ anchor: "Meeting", weekday: 3, meetingId: "m" })).toEqual({ anchor: "Meeting", meetingId: "m" });
  });

  it("starts the draft from the board settings, defaulting unsupported anchors to Monday", () => {
    expect(draftFromData({ anchor: "Weekday", weekday: 5, meetingId: null })).toEqual({ anchor: "Weekday", weekday: 5, meetingId: null });
    expect(draftFromData({ anchor: "None", weekday: null, meetingId: null }).anchor).toBe("Monday");
  });

  it("states the next sprint start and the default deadline rule", () => {
    const sprints = [s(5, Date.UTC(2026, 9, 26)), s(6, Date.UTC(2026, 10, 2))];
    const next = nextSprintAfter(sprints, sprints[0]!.startsOn, 0);
    expect(sprintSettingsFooter("Monday", next)).toEqual([
      "Next sprint starts Mon, Nov 2.",
      "New tasks are due on the last day of the sprint.",
    ]);
    expect(sprintSettingsFooter("Meeting", null)).toEqual([
      "No later sprint is scheduled.",
      "New tasks are due at the next meeting.",
    ]);
  });

  it("captions the sprint with its dates and marks the current one", () => {
    const sprint = s(6, Date.UTC(2026, 9, 30));
    expect(sprintCaption(sprint, sprint.startsOn, sprint.startsOn + 2 * DAY)).toBe("Sprint 6 · Oct 30 – Nov 5 · Current");
    expect(sprintCaption(sprint, null, sprint.startsOn)).toBe("Sprint 6 · Oct 30 – Nov 5");
  });

  it("says when the next sprint starts instead of Current between terms", () => {
    const sprint = s(1, Date.UTC(2027, 0, 5));
    expect(sprintCaption(sprint, sprint.startsOn, Date.UTC(2026, 11, 2))).toBe("Sprint 1 · Jan 5 – Jan 11 · Starts Jan 5");
  });
});
