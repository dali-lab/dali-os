import { describe, it, expect } from "vitest";
import type { GoogleEventView } from "~/calendar/lib/google-event-reads.server";
import { planTrackedConversion, trackedSeriesFromMaster, type KeyedRow } from "~/calendar/lib/tracked-series";

const master = (over: Partial<GoogleEventView> = {}): GoogleEventView => ({
  id: "master1",
  iCalUID: "master1@google.com",
  etag: null,
  status: "confirmed",
  updated: null,
  summary: "Team sync",
  location: null,
  description: null,
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TH"],
  recurringEventId: null,
  start: new Date("2026-09-17T19:00:00Z"),
  end: new Date("2026-09-17T20:00:00Z"),
  allDay: false,
  timeZone: "America/New_York",
  originalStart: null,
  organizerEmail: "ada@example.edu",
  organizerSelf: false,
  creatorEmail: null,
  guestsCanModify: false,
  continuation: null,
  attendeeEmails: null,
  optionalAttendeeEmails: null,
  ...over,
});

describe("trackedSeriesFromMaster", () => {
  it("takes the master's start, duration, id, uid and organizer", () => {
    const read = trackedSeriesFromMaster(master());

    expect(read).toEqual({
      ok: true,
      series: {
        externalEventId: "master1",
        iCalUID: "master1@google.com",
        rule: "FREQ=WEEKLY;BYDAY=TH",
        start: new Date("2026-09-17T19:00:00Z"),
        durationMinutes: 60,
        organizerEmail: "ada@example.edu",
        cancelledOccurrences: [],
      },
    });
  });

  it("picks the RRULE line even when an EXDATE line comes first", () => {
    const read = trackedSeriesFromMaster(
      master({ recurrence: ["EXDATE;TZID=America/New_York:20260924T150000", "RRULE:FREQ=WEEKLY;BYDAY=TH"] }),
    );

    expect(read).toMatchObject({ ok: true, series: { rule: "FREQ=WEEKLY;BYDAY=TH" } });
  });

  it("maps EXDATEs to the rule occurrences they cancel", () => {
    const read = trackedSeriesFromMaster(
      master({
        recurrence: [
          "RRULE:FREQ=WEEKLY;BYDAY=TH",
          "EXDATE;TZID=America/New_York:20260924T150000,20261008T150000",
          "EXDATE:20261015T190000Z",
        ],
      }),
    );

    expect(read.ok && read.series.cancelledOccurrences).toEqual([
      new Date("2026-09-24T19:00:00Z"),
      new Date("2026-10-08T19:00:00Z"),
      new Date("2026-10-15T19:00:00Z"),
    ]);
  });

  it("ignores an EXDATE that is not an occurrence of the rule", () => {
    const read = trackedSeriesFromMaster(
      master({ recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TH", "EXDATE;TZID=America/New_York:20260925T150000"] }),
    );

    expect(read.ok && read.series.cancelledOccurrences).toEqual([]);
  });

  it("turns a COUNT rule into an UNTIL rule", () => {
    const read = trackedSeriesFromMaster(master({ recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TH;COUNT=3"] }));

    expect(read.ok && read.series.rule).toBe("FREQ=WEEKLY;BYDAY=TH;UNTIL=20261001T190000Z");
  });

  it.each([
    ["an all-day series", { allDay: true }, "all_day"],
    ["a series with RDATE", { recurrence: ["RRULE:FREQ=WEEKLY", "RDATE:20261201T190000Z"] }, "rdate"],
    ["a series outside Eastern time", { timeZone: "America/Los_Angeles" }, "time_zone"],
    ["a series with no zone", { timeZone: null }, "time_zone"],
    ["a cancelled master", { status: "cancelled" as const }, "cancelled"],
    ["an event that does not repeat", { recurrence: [] }, "not_recurring"],
    ["a master with no end", { end: null }, "no_time"],
  ])("leaves %s as a one-off", (_, over, reason) => {
    expect(trackedSeriesFromMaster(master(over as Partial<GoogleEventView>))).toEqual({ ok: false, reason });
  });
});

describe("planTrackedConversion", () => {
  const row = {
    selectedAt: new Date("2026-10-01T19:00:00Z"),
    durationMinutes: 30,
    recurrenceRule: null as string | null,
    googleOrganizerEmail: null as string | null,
  };
  const keys = (...isos: string[]): KeyedRow[] => isos.map((iso) => ({ model: "MeetingAttendance", key: new Date(iso) }));

  it("does not touch a row that already has a rule", () => {
    expect(planTrackedConversion({ ...row, recurrenceRule: "FREQ=WEEKLY" }, master(), [])).toEqual({
      ok: false,
      reason: "already_a_series",
    });
  });

  it("reports why Google's series can't be stored", () => {
    expect(planTrackedConversion(row, master({ allDay: true }), [])).toEqual({ ok: false, reason: "all_day" });
  });

  it("returns the series to store and leaves keys on the rule alone", () => {
    const plan = planTrackedConversion(row, master(), keys("2026-10-01T19:00:00Z", "2026-10-08T19:00:00Z"));

    expect(plan).toMatchObject({ ok: true, moves: [], misses: [], series: { start: new Date("2026-09-17T19:00:00Z") } });
  });

  it("snaps a key off by a day or an hour to the nearest occurrence", () => {
    const plan = planTrackedConversion(row, master(), keys("2026-10-02T19:00:00Z", "2026-10-08T18:00:00Z"));

    expect(plan).toMatchObject({
      ok: true,
      moves: [
        { from: new Date("2026-10-02T19:00:00Z"), to: new Date("2026-10-01T19:00:00Z") },
        { from: new Date("2026-10-08T18:00:00Z"), to: new Date("2026-10-08T19:00:00Z") },
      ],
      misses: [],
    });
  });

  it("reports a key too far from any occurrence and does not move it", () => {
    const plan = planTrackedConversion(row, master(), [
      { model: "TimeEntry", key: new Date("2026-10-04T19:00:00Z") },
      { model: "Page", key: new Date("2026-10-04T19:00:00Z") },
    ]);

    expect(plan).toMatchObject({
      ok: true,
      moves: [],
      misses: [{ key: new Date("2026-10-04T19:00:00Z"), models: ["TimeEntry", "Page"], reason: "too_far" }],
    });
  });

  it("reports a key that would land on a key already in use", () => {
    const plan = planTrackedConversion(row, master(), keys("2026-10-01T19:00:00Z", "2026-10-02T19:00:00Z"));

    expect(plan).toMatchObject({
      ok: true,
      moves: [],
      misses: [{ key: new Date("2026-10-02T19:00:00Z"), reason: "collision" }],
    });
  });

  it("lets only one of two keys claim the same occurrence", () => {
    const plan = planTrackedConversion(row, master(), keys("2026-10-01T18:00:00Z", "2026-10-01T20:00:00Z"));

    expect(plan).toMatchObject({
      ok: true,
      moves: [{ from: new Date("2026-10-01T18:00:00Z"), to: new Date("2026-10-01T19:00:00Z") }],
      misses: [{ key: new Date("2026-10-01T20:00:00Z"), reason: "collision" }],
    });
  });

  it("honors a tighter tolerance", () => {
    const plan = planTrackedConversion(row, master(), keys("2026-10-02T19:00:00Z"), [], 60_000);

    expect(plan).toMatchObject({ ok: true, moves: [], misses: [{ reason: "too_far" }] });
  });

  it("adds cancelled exceptions for EXDATEs that have none yet", () => {
    const withExdates = master({
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TH", "EXDATE:20260924T190000Z,20261008T190000Z"],
    });
    const plan = planTrackedConversion(row, withExdates, [], [new Date("2026-09-24T19:00:00Z")]);

    expect(plan).toMatchObject({ ok: true, exceptionsToAdd: [new Date("2026-10-08T19:00:00Z")] });
  });
});
