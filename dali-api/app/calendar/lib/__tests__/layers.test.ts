import { describe, it, expect, vi } from "vitest";
import {
  buildGridDays,
  workEventsOnly,
  buildExternalLayer,
  buildAllDayItems,
  buildAllDayLayer,
  buildLoggedTimeLayer,
  buildLoggedSourceIndex,
  mergeLayers,
  highlightRole,
  externalCalendarLegend,
  perCalendarLegend,
  visibleExternalEvents,
  linkedEventFor,
  placeBlock,
  toGridRange,
} from "../layers";
import { EVENT_CORAL, eventSkin, formatHourMinute, roleColor } from "../event-block";
import type { EventBlock, LoaderData, TimeEntryDTO } from "../types";

// Minimal loader fixture — only the fields the builders read. Timezone UTC keeps
// the hour math trivial (zonedDayStartUtc(y,m,d,"UTC") === Date.UTC(y,m,d)).
function fixture(overrides: Partial<LoaderData> = {}): LoaderData {
  return {
    timezone: "UTC",
    externalEvents: [],
    timeEntries: [],
    calendarLinks: [],
    myRoles: [],
    canMarkCoreMeeting: false,
    ...overrides,
  } as unknown as LoaderData;
}

const WEEK = "2026-08-16T00:00:00.000Z"; // Sunday

describe("buildGridDays east of UTC", () => {
  it("starts the week on the Sunday it opens in the viewer's timezone", () => {
    const days = buildGridDays("2026-12-12T15:00:00.000Z", 7, "Asia/Seoul");
    expect(days.map((d) => d.dayOfWeek)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(days.map((d) => d.num)).toEqual([13, 14, 15, 16, 17, 18, 19]);
  });

  it("leaves a timezone behind UTC alone", () => {
    const days = buildGridDays("2026-12-13T05:00:00.000Z", 7, "America/New_York");
    expect(days.map((d) => d.num)).toEqual([13, 14, 15, 16, 17, 18, 19]);
  });
});

describe("buildGridDays", () => {
  it("builds N consecutive days from the anchor with correct weekdays", () => {
    const days = buildGridDays(WEEK, 7);
    expect(days).toHaveLength(7);
    expect(days[0].dayOfWeek).toBe(0); // Sunday
    expect(days[0].num).toBe(16);
    expect(days[6].dayOfWeek).toBe(6); // Saturday
    expect(days[6].num).toBe(22);
  });

  it("supports a single day (day view)", () => {
    expect(buildGridDays("2026-08-18T00:00:00.000Z", 1)).toHaveLength(1);
  });
});

describe("placement across daylight saving", () => {
  const TZ = "America/New_York";
  const FALL_BACK = "2026-11-01T00:00:00.000Z";
  const SPRING_FORWARD = "2027-03-14T00:00:00.000Z";

  type BlockInput = Parameters<typeof placeBlock>[4];

  function place(dayIso: string, startIso: string, endIso: string, block: Partial<BlockInput> = {}): EventBlock {
    const into: Record<number, EventBlock[]> = {};
    placeBlock(buildGridDays(dayIso, 1), TZ, startIso, endIso, block as BlockInput, into);
    return into[0][0];
  }

  function label(block: EventBlock): string {
    return `${formatHourMinute(block.startHour)} – ${formatHourMinute(block.startHour + block.duration)}`;
  }

  it("draws an event at its clock time on the fall-back day", () => {
    const block = place(FALL_BACK, "2026-11-01T17:00:00-05:00", "2026-11-01T18:00:00-05:00");
    expect(block).toMatchObject({ startHour: 17, duration: 1 });
    expect(label(block)).toBe("5:00 PM – 6:00 PM");
  });

  it("draws an event at its clock time on the spring-forward day", () => {
    const block = place(SPRING_FORWARD, "2027-03-14T17:00:00-04:00", "2027-03-14T18:00:00-04:00");
    expect(block).toMatchObject({ startHour: 17, duration: 1 });
    expect(label(block)).toBe("5:00 PM – 6:00 PM");
  });

  it("leaves events before the fall-back change where they were", () => {
    expect(place(FALL_BACK, "2026-11-01T00:30:00-04:00", "2026-11-01T01:00:00-04:00")).toMatchObject({
      startHour: 0.5,
      duration: 0.5,
    });
  });

  it("measures an event spanning the change by the clock", () => {
    expect(place(FALL_BACK, "2026-11-01T00:00:00-04:00", "2026-11-01T03:00:00-05:00")).toMatchObject({
      startHour: 0,
      duration: 3,
    });
    expect(place(SPRING_FORWARD, "2027-03-14T01:00:00-05:00", "2027-03-14T04:00:00-04:00")).toMatchObject({
      startHour: 1,
      duration: 3,
    });
  });

  it("uses real time for an event inside the repeated hour", () => {
    expect(place(FALL_BACK, "2026-11-01T01:30:00-04:00", "2026-11-01T01:15:00-05:00")).toMatchObject({
      startHour: 1.5,
      duration: 0.75,
    });
  });

  it("runs a block to the bottom of the grid when it ends at midnight", () => {
    expect(place(FALL_BACK, "2026-11-01T22:00:00-05:00", "2026-11-02T00:00:00-05:00")).toMatchObject({
      startHour: 22,
      duration: 2,
    });
  });

  it("clips an overnight event at the end of a DST day", () => {
    const into: Record<number, EventBlock[]> = {};
    placeBlock(
      buildGridDays(FALL_BACK, 2),
      TZ,
      "2026-11-01T23:00:00-05:00",
      "2026-11-02T01:00:00-05:00",
      {} as BlockInput,
      into,
    );
    expect(into[0][0]).toMatchObject({ startHour: 23, duration: 1 });
    expect(into[1][0]).toMatchObject({ startHour: 0, duration: 1 });
  });

  it("stops the after-buffer at the bottom of a 25-hour day", () => {
    const block = place(FALL_BACK, "2026-11-01T23:00:00-05:00", "2026-11-01T23:30:00-05:00", { bufferAfter: 2 });
    expect(block.bufferAfter).toBe(0.5);
  });

  it("agrees with toGridRange, which anchors the editor on a placed block", () => {
    const start = "2026-11-01T17:00:00-05:00";
    const end = "2026-11-01T18:00:00-05:00";
    const block = place(FALL_BACK, start, end);
    expect(toGridRange(buildGridDays(FALL_BACK, 1), TZ, start, end)).toEqual({
      dayIdx: 0,
      startHour: block.startHour,
      endHour: block.startHour + block.duration,
    });
  });

  it("keeps toGridRange's elapsed span for a range past the column", () => {
    const range = toGridRange(buildGridDays(FALL_BACK, 2), TZ, "2026-11-01T23:00:00-05:00", "2026-11-02T01:00:00-05:00");
    expect(range).toEqual({ dayIdx: 0, startHour: 23, endHour: 25 });
  });
});

describe("buildExternalLayer", () => {
  it("uses the calendar colour when present, else the coral fallback", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-16T09:00:00.000Z", endIso: "2026-08-16T10:00:00.000Z", title: "Colored", color: "#123456" },
        { startIso: "2026-08-16T12:00:00.000Z", endIso: "2026-08-16T13:00:00.000Z", title: "Plain", color: null },
      ] as LoaderData["externalEvents"],
    });
    const layer = buildExternalLayer(data, days);
    expect(layer[0]).toHaveLength(2);
    expect(layer[0][0]).toMatchObject({ label: "Colored", bgColor: "#123456" });
    expect(layer[0][1]).toMatchObject({ label: "Plain", className: EVENT_CORAL });
  });

  it("cuts an overnight event at midnight and continues it on the next day", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-16T22:00:00.000Z", endIso: "2026-08-17T02:00:00.000Z", title: "Overnight", color: null },
      ] as LoaderData["externalEvents"],
    });
    const layer = buildExternalLayer(data, days);
    // Sunday stops at the midnight line instead of stretching 2h past it.
    expect(layer[0]).toHaveLength(1);
    expect(layer[0][0]).toMatchObject({ label: "Overnight", startHour: 22, duration: 2 });
    expect(layer[1]).toHaveLength(1);
    expect(layer[1][0]).toMatchObject({ label: "Overnight", startHour: 0, duration: 2 });
  });

  it("draws a multi-day event on every visible day it covers, full height in between", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-16T23:00:00.000Z", endIso: "2026-08-18T01:00:00.000Z", title: "Conference", color: null },
      ] as LoaderData["externalEvents"],
    });
    const layer = buildExternalLayer(data, days);
    expect(layer[0][0]).toMatchObject({ startHour: 23, duration: 1 });
    expect(layer[1][0]).toMatchObject({ startHour: 0, duration: 24 });
    expect(layer[2][0]).toMatchObject({ startHour: 0, duration: 1 });
    expect(layer[3]).toBeUndefined();
  });

  it("places the spillover of an event that started before the visible window", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-15T23:00:00.000Z", endIso: "2026-08-16T01:00:00.000Z", title: "Late Saturday", color: null },
      ] as LoaderData["externalEvents"],
    });
    const layer = buildExternalLayer(data, days);
    expect(layer[0][0]).toMatchObject({ startHour: 0, duration: 1 });
  });

  it("does not spill onto the next day for an event ending exactly at midnight", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-16T22:00:00.000Z", endIso: "2026-08-17T00:00:00.000Z", title: "Until midnight", color: null },
      ] as LoaderData["externalEvents"],
    });
    const layer = buildExternalLayer(data, days);
    expect(layer[0]).toHaveLength(1);
    expect(layer[1]).toBeUndefined();
  });

  it("gives the block the RSVP identity the popover writes back with", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        {
          startIso: "2026-08-16T09:00:00.000Z", endIso: "2026-08-16T10:00:00.000Z",
          title: "Team sync", color: null, eventId: "ev1", linkId: "link1", calendarId: "cal-a",
          iCalUID: "uid-1@google.com", rsvp: "Pending",
        },
      ] as LoaderData["externalEvents"],
    });
    expect(buildExternalLayer(data, days)[0][0].rsvp).toEqual({
      via: "google",
      status: "Pending",
      eventId: "ev1",
      linkId: "link1",
      calendarId: "cal-a",
      recurringEventId: null,
      iCalUID: "uid-1@google.com",
    });
  });

  it("locks Edit and drag on a tracked meeting's block, with the reason", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        {
          startIso: "2026-08-16T09:00:00.000Z", endIso: "2026-08-16T10:00:00.000Z",
          title: "Team sync", color: null, eventId: "ev1", linkId: "link1", calendarId: "cal-a",
          writable: true, organizerName: "Ada Lovelace",
          meeting: {
            googleEventOrigin: "Tracked",
            trackedEdit: { message: "Time, title and guests come from Ada's Google Calendar. Ask Ada to change them.", passThrough: false },
          },
        },
      ] as LoaderData["externalEvents"],
    });
    const block = buildExternalLayer(data, days, undefined, vi.fn(), vi.fn(), vi.fn(), vi.fn())[0][0];
    expect(block.editLockedReason).toBe("Time, title and guests come from Ada's Google Calendar. Ask Ada to change them.");
    expect(block.onMoveResize).toBeUndefined();
    expect(block.onDelete).toBeDefined();
  });

  it("falls back to the generic copy when a tracked meeting carries no message", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        {
          startIso: "2026-08-16T09:00:00.000Z", endIso: "2026-08-16T10:00:00.000Z",
          title: "Team sync", color: null, eventId: "ev1", linkId: "link1", calendarId: "cal-a",
          writable: true, meeting: { googleEventOrigin: "Tracked" },
        },
      ] as LoaderData["externalEvents"],
    });
    const block = buildExternalLayer(data, days, undefined, vi.fn(), vi.fn(), vi.fn(), vi.fn())[0][0];
    expect(block.editLockedReason).toBe("Time, title and guests come from another Google Calendar.");
  });

  it("unlocks Edit and drag on a tracked meeting when edits pass through to Google", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        {
          startIso: "2026-08-16T09:00:00.000Z", endIso: "2026-08-16T10:00:00.000Z",
          title: "Team sync", color: null, eventId: "ev1", linkId: "link1", calendarId: "cal-a",
          writable: true,
          meeting: { googleEventOrigin: "Tracked", trackedEdit: { message: "blocked", passThrough: true } },
        },
      ] as LoaderData["externalEvents"],
    });
    const block = buildExternalLayer(data, days, undefined, vi.fn(), vi.fn(), vi.fn(), vi.fn())[0][0];
    expect(block.editLockedReason).toBeUndefined();
    expect(block.onMoveResize).toBeDefined();
  });

  it("leaves a created meeting's block editable and draggable", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        {
          startIso: "2026-08-16T09:00:00.000Z", endIso: "2026-08-16T10:00:00.000Z",
          title: "Team sync", color: null, eventId: "ev1", linkId: "link1", calendarId: "cal-a",
          writable: true, meeting: { googleEventOrigin: "Created" },
        },
      ] as LoaderData["externalEvents"],
    });
    const block = buildExternalLayer(data, days, undefined, vi.fn(), vi.fn(), vi.fn(), vi.fn())[0][0];
    expect(block.editLockedReason).toBeUndefined();
    expect(block.onMoveResize).toBeDefined();
  });

  it("offers no RSVP on an event the viewer isn't a guest on", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        {
          startIso: "2026-08-16T09:00:00.000Z", endIso: "2026-08-16T10:00:00.000Z",
          title: "Focus time", color: null, eventId: "ev1", linkId: "link1",
        },
      ] as LoaderData["externalEvents"],
    });
    expect(buildExternalLayer(data, days)[0][0].rsvp).toBeUndefined();
  });

  it("hides events from calendars in hiddenCalendarIds", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-16T09:00:00.000Z", endIso: "2026-08-16T10:00:00.000Z", title: "Personal", color: "#111", calendarId: "cal-a" },
        { startIso: "2026-08-16T12:00:00.000Z", endIso: "2026-08-16T13:00:00.000Z", title: "Class", color: "#222", calendarId: "cal-b" },
      ] as LoaderData["externalEvents"],
    });
    const layer = buildExternalLayer(data, days, new Set(["cal-a"]));
    expect(layer[0]).toHaveLength(1);
    expect(layer[0][0].label).toBe("Class");
  });
});

describe("visibleExternalEvents", () => {
  const at = { startIso: "2026-08-16T09:00:00.000Z", endIso: "2026-08-16T10:00:00.000Z", color: null };

  it("collapses the same event on several calendars into one, preferring the editable copy", () => {
    const events = [
      { ...at, title: "Standup", calendarId: "a", eventId: "e1", writable: false },
      { ...at, title: "Standup", calendarId: "b", eventId: "e2", writable: true },
      { ...at, title: "Other", calendarId: "a", eventId: "e3" },
    ] as LoaderData["externalEvents"];
    const out = visibleExternalEvents(events);
    expect(out.map((e) => e.eventId)).toEqual(["e2", "e3"]);
  });

  it("keeps the copy from a visible calendar when the other is hidden", () => {
    const events = [
      { ...at, title: "Standup", calendarId: "a", eventId: "e1", writable: true },
      { ...at, title: "Standup", calendarId: "b", eventId: "e2" },
    ] as LoaderData["externalEvents"];
    expect(visibleExternalEvents(events, new Set(["a"])).map((e) => e.eventId)).toEqual(["e2"]);
  });

  it("keeps same-titled events at different times, and never merges DALI blocks", () => {
    const events = [
      { ...at, title: "Standup", eventId: "e1" },
      { ...at, endIso: "2026-08-16T11:00:00.000Z", title: "Standup", eventId: "e2" },
      { ...at, title: "Standup", manualBlockId: "b1" },
    ] as LoaderData["externalEvents"];
    expect(visibleExternalEvents(events)).toHaveLength(3);
  });

  it("collapses copies whose times are the same instant written with different offsets", () => {
    // Google returns each calendar's own UTC offset verbatim, and DALI rewrites
    // its own copy in the lab zone — same moment, different strings.
    const events = [
      { ...at, title: "Standup", calendarId: "a", eventId: "e1" },
      {
        startIso: "2026-08-16T05:00:00.000-04:00",
        endIso: "2026-08-16T06:00:00.000-04:00",
        color: null,
        title: "Standup",
        calendarId: "b",
        eventId: "e2",
        writable: true,
      },
    ] as LoaderData["externalEvents"];
    expect(visibleExternalEvents(events).map((e) => e.eventId)).toEqual(["e2"]);
  });

  it("draws one block per event on the grid", () => {
    const data = fixture({
      externalEvents: [
        { ...at, title: "Standup", calendarId: "a", eventId: "e1" },
        { ...at, title: "Standup", calendarId: "b", eventId: "e2" },
      ] as LoaderData["externalEvents"],
    });
    expect(buildExternalLayer(data, buildGridDays(WEEK, 7))[0]).toHaveLength(1);
  });
});

describe("workEventsOnly", () => {
  const timesheetFixture = () =>
    fixture({
      externalEvents: [
        { startIso: "2026-08-17T09:00:00.000Z", endIso: "2026-08-17T10:00:00.000Z", title: "Studio", eventId: "ev-work" },
        { startIso: "2026-08-17T12:00:00.000Z", endIso: "2026-08-17T13:00:00.000Z", title: "Dentist", eventId: "ev-plain" },
        { startIso: "2026-08-17T15:00:00.000Z", endIso: "2026-08-17T16:00:00.000Z", title: "Busy read, no id" },
      ] as LoaderData["externalEvents"],
      timeEntries: [
        { id: "t1", sourceEventId: "ev-work", scheduledMeetingId: null, hours: 1, date: "2026-08-17T00:00:00.000Z" },
      ] as LoaderData["timeEntries"],
    });

  it("keeps only the events hours were logged against", () => {
    const data = timesheetFixture();
    const { byEvent } = buildLoggedSourceIndex(data);
    expect(workEventsOnly(data, byEvent).data.externalEvents.map((e) => e.title)).toEqual(["Studio"]);
  });

  it("drops every event when nothing is logged, and leaves the rest of the data alone", () => {
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-17T09:00:00.000Z", endIso: "2026-08-17T10:00:00.000Z", title: "Studio", eventId: "ev-work" },
      ] as LoaderData["externalEvents"],
    });
    const { data: narrowed } = workEventsOnly(data, new Map());
    expect(narrowed.externalEvents).toEqual([]);
    expect(narrowed.timezone).toBe(data.timezone);
    expect(data.externalEvents).toHaveLength(1); // input untouched
  });

  it("feeds the layer builders, so the grid draws work only", () => {
    const data = timesheetFixture();
    const days = buildGridDays(WEEK, 7);
    const { byEvent } = buildLoggedSourceIndex(data);
    const narrowed = workEventsOnly(data, byEvent);
    const layer = buildExternalLayer(narrowed.data, days, undefined, undefined, undefined, undefined, undefined, narrowed.accents);
    expect(layer[1].map((b) => b.label)).toEqual(["Studio"]);
    expect(layer[1][0].loggedAccent).toBeDefined();
  });

  // What narrowing per copy got wrong: the Timesheet drew an event the
  // Calendar had already converged into one block.
  it("draws one block for an event logged on two linked calendars, hours summed", () => {
    const slot = { startIso: "2026-08-17T09:00:00.000Z", endIso: "2026-08-17T10:00:00.000Z", color: null };
    const data = fixture({
      externalEvents: [
        { ...slot, title: "Studio", calendarId: "a", eventId: "ev-a" },
        { ...slot, title: "Studio", calendarId: "b", eventId: "ev-b", writable: true },
      ] as LoaderData["externalEvents"],
      timeEntries: [
        { id: "t1", sourceEventId: "ev-a", scheduledMeetingId: null, hours: 1, date: "2026-08-17T00:00:00.000Z" },
        { id: "t2", sourceEventId: "ev-b", scheduledMeetingId: null, hours: 2, date: "2026-08-17T00:00:00.000Z" },
      ] as LoaderData["timeEntries"],
    });
    const { byEvent } = buildLoggedSourceIndex(data);
    const narrowed = workEventsOnly(data, byEvent);
    expect(narrowed.data.externalEvents.map((e) => e.eventId)).toEqual(["ev-b"]);
    expect(narrowed.accents.get("ev-b")?.hours).toBe(3);
    const layer = buildExternalLayer(
      narrowed.data,
      buildGridDays(WEEK, 7),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      narrowed.accents,
    );
    expect(layer[1]).toHaveLength(1);
  });

  it("keeps the hours when the copy they were logged against loses the merge", () => {
    const slot = { startIso: "2026-08-17T09:00:00.000Z", endIso: "2026-08-17T10:00:00.000Z", color: null };
    const data = fixture({
      externalEvents: [
        { ...slot, title: "Studio", calendarId: "a", eventId: "ev-a" },
        { ...slot, title: "Studio", calendarId: "b", eventId: "ev-b", writable: true },
      ] as LoaderData["externalEvents"],
      timeEntries: [
        { id: "t1", sourceEventId: "ev-a", scheduledMeetingId: null, hours: 1, date: "2026-08-17T00:00:00.000Z" },
      ] as LoaderData["timeEntries"],
    });
    const { byEvent } = buildLoggedSourceIndex(data);
    const narrowed = workEventsOnly(data, byEvent);
    // The editable copy draws, and it carries the other copy's hours.
    expect(narrowed.data.externalEvents.map((e) => e.eventId)).toEqual(["ev-b"]);
    expect(narrowed.accents.get("ev-b")?.hours).toBe(1);
  });
});

describe("perCalendarLegend", () => {
  it("groups enabled sub-calendars by account, labelling primaries", () => {
    const data = fixture({
      calendarLinks: [
        {
          id: "l1",
          displayName: "Work",
          externalEmail: "me@work.com",
          subCalendars: [
            { id: "c1", summary: "me@work.com", color: "#aaa", enabled: true, primary: true },
            { id: "c2", summary: "Classes", color: "#aaa", enabled: true, primary: false },
            { id: "c3", summary: "Off", color: "#bbb", enabled: false, primary: false },
          ],
        },
      ] as unknown as LoaderData["calendarLinks"],
    });
    expect(perCalendarLegend(data)).toEqual([
      {
        account: "Work",
        calendars: [
          { id: "c1", label: "Primary", color: "#aaa" }, // primary → "Primary", not the email
          { id: "c2", label: "Classes", color: "#aaa" },
        ],
      },
    ]);
  });

  it("keeps each account's calendars in their own group", () => {
    const data = fixture({
      calendarLinks: [
        {
          id: "l1",
          displayName: null,
          externalEmail: "a@x.com",
          subCalendars: [{ id: "c1", summary: "a@x.com", color: "#111", enabled: true, primary: true }],
        },
        {
          id: "l2",
          displayName: null,
          externalEmail: "b@y.com",
          subCalendars: [{ id: "c2", summary: "b@y.com", color: "#222", enabled: true, primary: true }],
        },
      ] as unknown as LoaderData["calendarLinks"],
    });
    const groups = perCalendarLegend(data);
    expect(groups.map((g) => g.account)).toEqual(["a@x.com", "b@y.com"]);
    expect(groups.every((g) => g.calendars.length === 1)).toBe(true);
  });
});

describe("buildLoggedTimeLayer", () => {
  it("places timed entries and honours excluded roles", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      timeEntries: [
        {
          id: "t1",
          source: "Manual",
          scheduledMeetingId: null,
          manualBlockId: null,
          meetingNotePageId: null,
          assignmentType: null,
          roleRefId: null,
          projectId: null,
          date: "2026-08-19",
          hours: 2,
          note: "Design",
          startTime: "2026-08-19T13:00:00.000Z",
          endTime: "2026-08-19T15:00:00.000Z",
        },
      ] as LoaderData["timeEntries"],
    });
    const layer = buildLoggedTimeLayer(data, days);
    expect(layer[3][0]).toMatchObject({ label: "Design", startHour: 13, duration: 2 });

    // Excluding the unassigned bucket (this entry's role) drops it.
    const filtered = buildLoggedTimeLayer(data, days, { excludedRoleKeys: new Set(["unassigned"]) });
    expect(Object.keys(filtered)).toHaveLength(0);
  });

  it("flags entries with no role and/or no note, and leaves complete ones alone", () => {
    const days = buildGridDays(WEEK, 7);
    const base = {
      source: "Manual", scheduledMeetingId: null, manualBlockId: null, meetingNotePageId: null,
      projectId: null, date: "2026-08-19", hours: 1,
      startTime: "2026-08-19T13:00:00.000Z", endTime: "2026-08-19T14:00:00.000Z",
    };
    const data = fixture({
      timeEntries: [
        { ...base, id: "none", assignmentType: null, roleRefId: null, note: null },
        { ...base, id: "no-role", assignmentType: null, roleRefId: null, note: "Design" },
        { ...base, id: "no-note", assignmentType: "Position", roleRefId: "r1", note: "   " },
        { ...base, id: "ok", assignmentType: "Position", roleRefId: "r1", note: "Design" },
      ] as unknown as LoaderData["timeEntries"],
    });
    const issues = (buildLoggedTimeLayer(data, days)[3] ?? []).map((b) => b.issue);
    expect(issues).toEqual([
      "Missing a role and a note",
      "Missing a role",
      "Missing a note",
      undefined,
    ]);
  });

  it("gives every entry a hex fill so it draws as a pastel block, custom role colours winning", () => {
    const days = buildGridDays(WEEK, 7);
    const base = {
      source: "Manual", scheduledMeetingId: null, manualBlockId: null, meetingNotePageId: null,
      projectId: null, date: "2026-08-19", hours: 1, note: "Design",
      startTime: "2026-08-19T13:00:00.000Z", endTime: "2026-08-19T14:00:00.000Z",
    };
    const data = fixture({
      timeEntries: [
        { ...base, id: "hashed", assignmentType: "Position", roleRefId: "r1" },
        { ...base, id: "custom", assignmentType: "Position", roleRefId: "r2" },
      ] as unknown as LoaderData["timeEntries"],
    });
    const [hashed, custom] = buildLoggedTimeLayer(data, days, { roleColors: { "Position:r2": "#7E57C2" } })[3]!;
    expect(hashed!.bgColor).toBe(roleColor("Position:r1").hex);
    expect(eventSkin(hashed!).pastel).toBe(true);
    expect(custom!.bgColor).toBe("#7E57C2");
    expect(eventSkin(custom!).pastel).toBe(true);
  });
});

describe("buildLoggedTimeLayer retiming", () => {
  const entry = (id: string) => ({
    id, source: "Manual", scheduledMeetingId: null, manualBlockId: null, meetingNotePageId: null,
    assignmentType: "Position", roleRefId: "r1", projectId: null, date: "2026-08-19", hours: 2, note: "Design",
    startTime: "2026-08-19T13:00:00.000Z", endTime: "2026-08-19T15:00:00.000Z",
  });

  it("makes saved entries draggable and reports the entry with its new hours", () => {
    const days = buildGridDays(WEEK, 7);
    const onEntryRetime = vi.fn();
    const data = fixture({ timeEntries: [entry("t1")] as unknown as LoaderData["timeEntries"] });
    const [block] = buildLoggedTimeLayer(data, days, { onEntryRetime })[3]!;
    block!.onMoveResize!(14, 16.5, 4);
    expect(onEntryRetime).toHaveBeenCalledWith(
      expect.objectContaining({ id: "t1" }),
      "2026-08-19T13:00:00.000Z",
      14,
      16.5,
      4,
    );
  });

  it("leaves entries still saving, and every entry without a handler, fixed", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      timeEntries: [entry("pending:abc"), entry("t1")] as unknown as LoaderData["timeEntries"],
    });
    const withHandler = buildLoggedTimeLayer(data, days, { onEntryRetime: vi.fn() })[3]!;
    expect(withHandler.map((b) => Boolean(b.onMoveResize))).toEqual([false, true]);
    const without = buildLoggedTimeLayer(data, days)[3]!;
    expect(without.every((b) => !b.onMoveResize)).toBe(true);
  });

  it("keeps an overnight entry's clipped segments fixed", () => {
    const days = buildGridDays(WEEK, 7);
    const overnight = { ...entry("t1"), startTime: "2026-08-19T22:00:00.000Z", endTime: "2026-08-20T02:00:00.000Z" };
    const data = fixture({ timeEntries: [overnight] as unknown as LoaderData["timeEntries"] });
    const layer = buildLoggedTimeLayer(data, days, { onEntryRetime: vi.fn() });
    expect(layer[3]![0]!.onMoveResize).toBeUndefined();
    expect(layer[4]![0]!.onMoveResize).toBeUndefined();
  });
});

describe("logged-time de-duplication", () => {
  const days = buildGridDays(WEEK, 7); // 2026-08-18 is Tuesday = index 2

  function loggedFixture() {
    return fixture({
      timeEntries: [
        {
          id: "t-m", source: "Meeting", scheduledMeetingId: "m1", manualBlockId: null, meetingNotePageId: null,
          assignmentType: null, roleRefId: null, projectId: null, date: "2026-08-18", hours: 0.5, note: null,
          startTime: "2026-08-18T10:00:00.000Z", endTime: "2026-08-18T10:30:00.000Z",
        },
        {
          id: "t-s", source: "Manual", scheduledMeetingId: null, manualBlockId: null, meetingNotePageId: null,
          assignmentType: null, roleRefId: null, projectId: null, date: "2026-08-18", hours: 1, note: "Email",
          startTime: "2026-08-18T16:00:00.000Z", endTime: "2026-08-18T17:00:00.000Z",
        },
        // The work half of a calendar event ("count this as work"): same shape
        // as a meeting-sourced row, keyed on the event instead.
        {
          id: "t-e", source: "Manual", scheduledMeetingId: null, sourceEventId: "e1", manualBlockId: null,
          meetingNotePageId: null, assignmentType: null, roleRefId: null, projectId: null,
          date: "2026-08-18", hours: 2, note: "Studio",
          startTime: "2026-08-18T13:00:00.000Z", endTime: "2026-08-18T15:00:00.000Z",
        },
      ] as LoaderData["timeEntries"],
    });
  }

  it("indexes sourced logged hours by meeting and by event", () => {
    const idx = buildLoggedSourceIndex(loggedFixture());
    expect(idx.byMeeting.get("m1")?.hours).toBe(0.5);
    expect(idx.byEvent.get("e1")?.hours).toBe(2);
    // A standalone entry belongs to neither index — it draws its own block.
    expect(idx.byMeeting.size).toBe(1);
    expect(idx.byEvent.size).toBe(1);
  });

  it("sums repeat logs against one event and takes the role's colour override", () => {
    const data = loggedFixture();
    data.timeEntries = [
      ...data.timeEntries,
      {
        ...data.timeEntries[2]!, id: "t-e2", hours: 1.5,
        startTime: "2026-08-18T18:00:00.000Z", endTime: "2026-08-18T19:30:00.000Z",
      },
    ];
    const idx = buildLoggedSourceIndex(data, undefined, { unassigned: "#abcdef" });
    expect(idx.byEvent.get("e1")?.hours).toBe(3.5);
    expect(idx.byEvent.get("e1")?.color).toBe("#abcdef");
  });

  it("indexes nothing for a role that's filtered out", () => {
    const idx = buildLoggedSourceIndex(loggedFixture(), new Set(["unassigned"]));
    expect(idx.byMeeting.size).toBe(0);
    expect(idx.byEvent.size).toBe(0);
  });

  it("suppresses sourced entries whose source layer is visible, keeps standalone", () => {
    const logged = buildLoggedTimeLayer(loggedFixture(), days, {
      suppressSourced: { meetings: true, events: true },
    });
    expect((logged[2] ?? []).map((b) => b.label)).toEqual(["Email"]);
  });

  it("keeps a sourced entry when its source layer is hidden", () => {
    const logged = buildLoggedTimeLayer(loggedFixture(), days, {
      suppressSourced: { meetings: false, events: false },
    });
    const labels = (logged[2] ?? []).map((b) => b.label);
    expect(labels).toContain("Meeting"); // meeting hidden → its logged block still draws
    expect(labels).toContain("Studio"); // ditto the work-marked event's entry
    expect(labels).toContain("Email");
  });

  it("accents a work-marked event's own block instead of drawing a second one", () => {
    const data = loggedFixture();
    data.externalEvents = [
      { startIso: "2026-08-18T13:00:00.000Z", endIso: "2026-08-18T15:00:00.000Z", title: "Studio", color: null, calendarId: "c1", eventId: "e1", writable: true },
      { startIso: "2026-08-18T20:00:00.000Z", endIso: "2026-08-18T21:00:00.000Z", title: "Plain", color: null, calendarId: "c1", eventId: "e2", writable: true },
    ] as LoaderData["externalEvents"];
    const idx = buildLoggedSourceIndex(data);
    const external = buildExternalLayer(data, days, undefined, undefined, undefined, undefined, undefined, idx.byEvent);
    const blocks = external[2] ?? [];
    expect(blocks.find((b) => b.label === "Studio")?.loggedAccent?.hours).toBe(2);
    expect(blocks.find((b) => b.label === "Plain")?.loggedAccent).toBeUndefined();
  });

  it("passes the incomplete flag to the source block the entry hides behind", () => {
    const data = loggedFixture();
    // t-e (the work-marked event's entry) has a note but no role.
    data.externalEvents = [
      { startIso: "2026-08-18T13:00:00.000Z", endIso: "2026-08-18T15:00:00.000Z", title: "Studio", color: null, calendarId: "c1", eventId: "e1", writable: true },
    ] as LoaderData["externalEvents"];
    const idx = buildLoggedSourceIndex(data);
    expect(idx.byEvent.get("e1")?.incomplete).toBe(true);
    const external = buildExternalLayer(data, days, undefined, undefined, undefined, undefined, undefined, idx.byEvent);
    expect((external[2] ?? [])[0]?.issue).toBe("Logged time is missing a role or a note");
  });

  it("leaves a complete entry's source block unflagged", () => {
    const data = loggedFixture();
    data.timeEntries = data.timeEntries.map((t) =>
      t.id === "t-e" ? { ...t, assignmentType: "Position", roleRefId: "r1" } : t,
    ) as LoaderData["timeEntries"];
    data.externalEvents = [
      { startIso: "2026-08-18T13:00:00.000Z", endIso: "2026-08-18T15:00:00.000Z", title: "Studio", color: null, calendarId: "c1", eventId: "e1", writable: true },
    ] as LoaderData["externalEvents"];
    const idx = buildLoggedSourceIndex(data);
    expect(idx.byEvent.get("e1")?.incomplete).toBe(false);
    const external = buildExternalLayer(data, days, undefined, undefined, undefined, undefined, undefined, idx.byEvent);
    expect((external[2] ?? [])[0]?.issue).toBeUndefined();
  });

  it("draws events plain when the logged layer is off (no accents passed)", () => {
    const data = loggedFixture();
    data.externalEvents = [
      { startIso: "2026-08-18T13:00:00.000Z", endIso: "2026-08-18T15:00:00.000Z", title: "Studio", color: null, calendarId: "c1", eventId: "e1", writable: true },
    ] as LoaderData["externalEvents"];
    const external = buildExternalLayer(data, days);
    expect((external[2] ?? [])[0]?.loggedAccent).toBeUndefined();
  });
});

describe("buildAllDayItems (Google CRUD)", () => {
  it("buckets all-day events into every day they cover (end exclusive) and skips timed", () => {
    const days = buildGridDays(WEEK, 7); // Sun 8/16 … Sat 8/22
    const data = fixture({
      externalEvents: [
        // 2-day all-day event Mon–Tue (end exclusive Wed).
        { startIso: "2026-08-17T00:00:00.000Z", endIso: "2026-08-19T00:00:00.000Z", title: "Trip", color: "#123", allDay: true, calendarId: "c1", eventId: "e1", writable: true },
        // A timed event — must NOT appear in the all-day band.
        { startIso: "2026-08-17T14:00:00.000Z", endIso: "2026-08-17T15:00:00.000Z", title: "Timed", color: null },
      ] as LoaderData["externalEvents"],
    });
    const band = buildAllDayItems(data, days);
    expect(band[1]?.map((e) => e.title)).toEqual(["Trip"]); // Mon
    expect(band[2]?.map((e) => e.title)).toEqual(["Trip"]); // Tue
    expect(band[3]).toBeUndefined(); // Wed — end is exclusive
    expect(band[0]).toBeUndefined(); // Sun — before it starts
  });

  it("keeps a single-day all-day event on one column when columns are local-midnight anchored", () => {
    // The real app snaps grid columns to the viewer's *local* midnight, so in
    // EDT (UTC-4) each day's dateUtc sits at 04:00Z — while Google stores an
    // all-day event at UTC midnight. Labor Day (Sep 7) must land on Mon only,
    // not bleed onto Sun Sep 6.
    const days = buildGridDays("2026-09-06T04:00:00.000Z", 7); // Sun 9/6 … Sat 9/12, EDT midnights
    const data = fixture({
      externalEvents: [
        { startIso: "2026-09-07T00:00:00.000Z", endIso: "2026-09-08T00:00:00.000Z", title: "Labor Day", color: null, allDay: true },
      ] as LoaderData["externalEvents"],
    });
    const band = buildAllDayItems(data, days);
    expect(band[0]).toBeUndefined(); // Sun 9/6 — event has not started
    expect(band[1]?.map((e) => e.title)).toEqual(["Labor Day"]); // Mon 9/7 only
    expect(band[2]).toBeUndefined(); // Tue 9/8 — end is exclusive
  });

  it("respects hidden calendars", () => {
    const days = buildGridDays(WEEK, 7);
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-17T00:00:00.000Z", endIso: "2026-08-18T00:00:00.000Z", title: "Hidden", color: null, allDay: true, calendarId: "c1" },
      ] as LoaderData["externalEvents"],
    });
    expect(Object.keys(buildAllDayItems(data, days, new Set(["c1"])))).toHaveLength(0);
  });
});

describe("buildAllDayLayer (month/agenda)", () => {
  it("emits full-day EventBlocks that sort first and reuse the civil-date bucketing", () => {
    const days = buildGridDays(WEEK, 7); // Sun 8/16 … Sat 8/22
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-17T00:00:00.000Z", endIso: "2026-08-19T00:00:00.000Z", title: "Trip", color: "#123", allDay: true, calendarId: "c1", eventId: "e1", writable: true },
        // Timed events are the band's concern elsewhere — skipped here too.
        { startIso: "2026-08-17T14:00:00.000Z", endIso: "2026-08-17T15:00:00.000Z", title: "Timed", color: null },
      ] as LoaderData["externalEvents"],
    });
    const layer = buildAllDayLayer(data, days);
    expect(layer[1]?.map((b) => b.label)).toEqual(["Trip"]); // Mon
    expect(layer[2]?.map((b) => b.label)).toEqual(["Trip"]); // Tue
    expect(layer[3]).toBeUndefined(); // Wed — end exclusive
    expect(layer[1][0]).toMatchObject({ allDay: true, startHour: 0, duration: 24, bgColor: "#123" });
  });

  it("does not bleed a single-day all-day event across columns anchored at local midnight", () => {
    const days = buildGridDays("2026-09-06T04:00:00.000Z", 7); // EDT midnights
    const data = fixture({
      externalEvents: [
        { startIso: "2026-09-07T00:00:00.000Z", endIso: "2026-09-08T00:00:00.000Z", title: "Labor Day", color: null, allDay: true },
      ] as LoaderData["externalEvents"],
    });
    const layer = buildAllDayLayer(data, days);
    expect(layer[0]).toBeUndefined(); // Sun 9/6
    expect(layer[1]?.map((b) => b.label)).toEqual(["Labor Day"]); // Mon 9/7 only
    expect(layer[2]).toBeUndefined(); // Tue 9/8
  });
});

describe("mergeLayers", () => {
  it("concatenates blocks per day across layers", () => {
    const a = { 0: [{ startHour: 9 }], 1: [{ startHour: 10 }] } as unknown as Record<number, never>;
    const b = { 0: [{ startHour: 12 }] } as unknown as Record<number, never>;
    const merged = mergeLayers(a, b);
    expect(merged[0]).toHaveLength(2);
    expect(merged[1]).toHaveLength(1);
  });
});

describe("externalCalendarLegend", () => {
  it("dedupes enabled coloured sub-calendars by colour", () => {
    const data = fixture({
      calendarLinks: [
        {
          id: "l1",
          subCalendars: [
            { id: "c1", summary: "Personal", color: "#aaa", enabled: true, primary: true },
            { id: "c2", summary: "Dupe", color: "#aaa", enabled: true, primary: false },
            { id: "c3", summary: "Off", color: "#bbb", enabled: false, primary: false },
          ],
        },
      ] as unknown as LoaderData["calendarLinks"],
    });
    const legend = externalCalendarLegend(data);
    expect(legend).toEqual([{ swatch: "#aaa", label: "Personal" }]);
  });
});

describe("linkedEventFor", () => {
  const events = [
    { startIso: "2026-08-18T13:00:00.000Z", endIso: "2026-08-18T15:00:00.000Z", title: "Studio", color: null, eventId: "e1" },
    {
      startIso: "2026-08-11T10:00:00.000Z", endIso: "2026-08-11T10:30:00.000Z", title: "Standup", color: null, eventId: "g1",
      meeting: { meetingId: "m1", occurrenceStart: "2026-08-11T10:00:00.000Z" },
    },
    {
      startIso: "2026-08-18T10:00:00.000Z", endIso: "2026-08-18T10:30:00.000Z", title: "Standup", color: null, eventId: "g2",
      meeting: { meetingId: "m1", occurrenceStart: "2026-08-18T10:00:00.000Z" },
    },
  ] as LoaderData["externalEvents"];
  const entry = (over: Partial<TimeEntryDTO>) =>
    ({ scheduledMeetingId: null, occurrenceStart: null, sourceEventId: null, ...over }) as TimeEntryDTO;

  it("finds the event the hours were logged against", () => {
    expect(linkedEventFor(entry({ sourceEventId: "e1" }), events)?.title).toBe("Studio");
  });

  it("finds the one occurrence a meeting entry is for, even after the entry is retimed", () => {
    const t = entry({
      scheduledMeetingId: "m1",
      occurrenceStart: "2026-08-18T10:00:00.000Z",
      startTime: "2026-08-18T11:00:00.000Z",
    });
    expect(linkedEventFor(t, events)?.eventId).toBe("g2");
  });

  it("is null for a standalone entry or an event that isn't loaded", () => {
    expect(linkedEventFor(entry({}), events)).toBeNull();
    expect(linkedEventFor(entry({ sourceEventId: "gone" }), events)).toBeNull();
    expect(
      linkedEventFor(entry({ scheduledMeetingId: "m1", occurrenceStart: "2026-08-25T10:00:00.000Z" }), events),
    ).toBeNull();
  });
});

describe("role highlight", () => {
  const entry = (id: string, roleRefId: string | null, hour: number, extra: Partial<TimeEntryDTO> = {}) =>
    ({
      id, source: "Manual", scheduledMeetingId: null, manualBlockId: null, meetingNotePageId: null,
      assignmentType: roleRefId ? "Project" : null, roleRefId, projectId: null,
      date: "2026-08-18", hours: 1, note: id,
      startTime: `2026-08-18T${String(hour).padStart(2, "0")}:00:00.000Z`,
      endTime: `2026-08-18T${String(hour + 1).padStart(2, "0")}:00:00.000Z`,
      ...extra,
    }) as TimeEntryDTO;

  it("tags each logged block with its role", () => {
    const data = fixture({ timeEntries: [entry("a", "p1", 9), entry("u", null, 11)] });
    const blocks = buildLoggedTimeLayer(data, buildGridDays(WEEK, 7))[2]!;
    expect(blocks.map((b) => b.roleKeys)).toEqual([["Project:p1"], ["unassigned"]]);
  });

  it("collects every role logged against an event, once each", () => {
    const data = fixture({
      timeEntries: [
        entry("a", "p1", 9, { sourceEventId: "e1" }),
        entry("b", "p2", 10, { sourceEventId: "e1" }),
        entry("c", "p1", 11, { sourceEventId: "e1" }),
      ],
    });
    expect(buildLoggedSourceIndex(data).byEvent.get("e1")?.roleKeys).toEqual(["Project:p1", "Project:p2"]);
  });

  it("carries the roles onto the event block that stands in for the entries", () => {
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-18T09:00:00.000Z", endIso: "2026-08-18T10:00:00.000Z", title: "Studio", eventId: "e1" },
      ] as LoaderData["externalEvents"],
      timeEntries: [entry("a", "p1", 9, { sourceEventId: "e1" })],
    });
    const { byEvent } = buildLoggedSourceIndex(data);
    const layer = buildExternalLayer(data, buildGridDays(WEEK, 7), undefined, undefined, undefined, undefined, undefined, byEvent);
    expect(layer[2]![0]!.roleKeys).toEqual(["Project:p1"]);
  });

  it("merges the roles when converged copies of one event are logged separately", () => {
    const accent = (roleKey: string) => ({ color: "#000", hours: 1, roleKeys: [roleKey] });
    const data = fixture({
      externalEvents: [
        { startIso: "2026-08-18T09:00:00.000Z", endIso: "2026-08-18T10:00:00.000Z", title: "Studio", eventId: "e1" },
        { startIso: "2026-08-18T09:00:00.000Z", endIso: "2026-08-18T10:00:00.000Z", title: "Studio", eventId: "e2" },
      ] as LoaderData["externalEvents"],
    });
    const { accents } = workEventsOnly(data, new Map([["e1", accent("Project:p1")], ["e2", accent("Project:p2")]]));
    expect([...accents.values()].map((a) => a.roleKeys)).toEqual([["Project:p1", "Project:p2"]]);
  });

  it("fades every block that isn't the hovered role's, including untagged ones", () => {
    const byDay = {
      1: [{ label: "a", roleKeys: ["Project:p1"] }, { label: "b", roleKeys: ["Project:p2"] }],
      2: [{ label: "class" }, { label: "both", roleKeys: ["Project:p2", "Project:p1"] }],
    } as unknown as Parameters<typeof highlightRole>[0];
    const out = highlightRole(byDay, "Project:p1");
    expect(out[1]!.map((b) => [b.label, Boolean(b.dimmed)])).toEqual([["a", false], ["b", true]]);
    expect(out[2]!.map((b) => [b.label, Boolean(b.dimmed)])).toEqual([["class", true], ["both", false]]);
    expect(byDay[1]![1]!.dimmed).toBeUndefined();
  });

  it("leaves the grid alone with no role hovered", () => {
    const byDay = { 1: [{ label: "a", roleKeys: ["Project:p1"] }] } as unknown as Parameters<typeof highlightRole>[0];
    expect(highlightRole(byDay, null)).toBe(byDay);
  });
});

describe("buildExternalLayer addMeet", () => {
  const addMeetFor = (extra: Record<string, unknown>) =>
    buildExternalLayer(
      fixture({
        externalEvents: [
          {
            startIso: "2026-08-16T09:00:00.000Z", endIso: "2026-08-16T10:00:00.000Z", title: "Sync", color: null,
            eventId: "ev1", linkId: "link1", calendarId: "cal-a", ...extra,
          },
        ] as LoaderData["externalEvents"],
      }),
      buildGridDays(WEEK, 7),
    )[0][0].addMeet;

  it("is offered on an editable event with no video link", () => {
    expect(addMeetFor({ writable: true, links: [{ label: "Open", href: "x", kind: "source" }] })).toEqual({
      eventId: "ev1", recurringEventId: null, iCalUID: null, linkId: "link1", calendarId: "cal-a",
    });
  });

  it("is not offered when a video link exists, the event is read-only, or it is still saving", () => {
    expect(addMeetFor({ writable: true, links: [{ label: "Join", href: "x", kind: "video" }] })).toBeUndefined();
    expect(addMeetFor({ writable: false })).toBeUndefined();
    expect(addMeetFor({ writable: true, pending: true })).toBeUndefined();
  });

  it("follows who can manage a DALI meeting, not whose calendar it is on", () => {
    expect(addMeetFor({ writable: false, meeting: { canInvite: true } })).toBeDefined();
    expect(addMeetFor({ writable: true, meeting: { canInvite: false } })).toBeUndefined();
  });

  it("is offered on a tracked meeting only when edits pass through to Google", () => {
    const tracked = (passThrough: boolean) => ({
      writable: true,
      meeting: { canInvite: true, googleEventOrigin: "Tracked", trackedEdit: { message: "blocked", passThrough } },
    });
    expect(addMeetFor(tracked(false))).toBeUndefined();
    expect(addMeetFor(tracked(true))).toBeDefined();
  });
});
