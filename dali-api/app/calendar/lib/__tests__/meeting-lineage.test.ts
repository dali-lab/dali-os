import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/calendar/lib/general-calendar", () => ({ isGeneralCalendarEvent: vi.fn(() => false) }));
vi.mock("~/calendar/lib/repeat-terms.server", () => ({ repeatTermOptions: vi.fn(async () => []) }));

import { prisma } from "~/lib/db.server";
import { lineageRowAt, matchMeetingForInstance } from "~/calendar/lib/meeting-occurrences";
import { meetingsForExternalEvents } from "~/calendar/lib/calendar-external.server";
import type { CalendarEvent } from "~/calendar/lib/google-calendar.server";

const UID = "evt1@google.com";
const RULE = "FREQ=WEEKLY;BYDAY=TU";

type Row = {
  id: string;
  continuesFromId: string | null;
  selectedAt: Date;
  iCalUID: string | null;
  externalEventId: string | null;
};

const row = (over: Partial<Row>): Row => ({
  id: "p",
  continuesFromId: null,
  selectedAt: new Date("2026-09-01T14:00:00Z"),
  iCalUID: UID,
  externalEventId: null,
  ...over,
});

const parent = row({ id: "p" });
const cont1 = row({ id: "c1", continuesFromId: "p", selectedAt: new Date("2026-10-20T15:00:00Z"), externalEventId: "evt1" });
const cont2 = row({ id: "c2", continuesFromId: "c1", selectedAt: new Date("2026-11-17T16:00:00Z"), externalEventId: "evt1" });

describe("lineageRowAt", () => {
  it("picks the parent for an instance before the cut", () => {
    expect(lineageRowAt(cont1, [parent, cont1], new Date("2026-10-13T14:00:00Z"))).toBe(parent);
  });

  it("picks the continuation at and after the cut", () => {
    expect(lineageRowAt(parent, [parent, cont1], new Date("2026-10-20T15:00:00Z"))).toBe(cont1);
    expect(lineageRowAt(parent, [parent, cont1], new Date("2026-12-01T15:00:00Z"))).toBe(cont1);
  });

  it("treats an instance up to twelve hours before the continuation's first start as the continuation's", () => {
    expect(lineageRowAt(parent, [parent, cont1], new Date("2026-10-20T14:00:00Z"))).toBe(cont1);
  });

  it("walks a chain of two continuations by range", () => {
    const rows = [cont2, parent, cont1];
    expect(lineageRowAt(cont2, rows, new Date("2026-10-06T14:00:00Z"))).toBe(parent);
    expect(lineageRowAt(cont2, rows, new Date("2026-11-03T15:00:00Z"))).toBe(cont1);
    expect(lineageRowAt(parent, rows, new Date("2026-11-24T16:00:00Z"))).toBe(cont2);
  });

  it("takes the newest row when the instance time is unknown", () => {
    expect(lineageRowAt(parent, [parent, cont1, cont2], null)).toBe(cont2);
  });

  it("leaves a lone row and unrelated rows with the same uid alone", () => {
    expect(lineageRowAt(parent, [parent], new Date("2026-10-13T14:00:00Z"))).toBe(parent);
    const stray = row({ id: "s", selectedAt: new Date("2026-10-30T14:00:00Z") });
    expect(lineageRowAt(parent, [parent, stray], new Date("2026-11-03T14:00:00Z"))).toBe(parent);
  });

  it("never considers an _R split's own row, which keeps its own id and uid", () => {
    const split = row({
      id: "r",
      continuesFromId: "p",
      selectedAt: new Date("2026-10-20T16:00:00Z"),
      iCalUID: "evt1_R20261020T140000@google.com",
      externalEventId: "evt1_R20261020T140000",
    });
    const byExternalId = new Map([[split.externalEventId!, split]]);
    const byICalUID = new Map([[split.iCalUID!, split], [parent.iCalUID!, parent]]);
    const instance = { eventId: "evt1_R20261020T140000_20261027T160000Z", recurringEventId: "evt1_R20261020T140000", iCalUID: split.iCalUID };
    expect(matchMeetingForInstance(instance, new Date("2026-10-27T16:00:00Z"), byICalUID, byExternalId, [parent, split])).toBe(split);
    expect(lineageRowAt(parent, [parent, split], new Date("2026-10-13T14:00:00Z"))).toBe(parent);
  });
});

describe("a continuation inserted by a tracked following edit, which has its own iCalUID", () => {
  const NEW_UID = "newevt@google.com";
  const made = row({
    id: "c-new",
    continuesFromId: "p",
    selectedAt: new Date("2026-10-20T16:00:00Z"),
    iCalUID: NEW_UID,
    externalEventId: "newevt",
  });
  const old = { ...parent, externalEventId: "evt1" };
  const rows = [old, made];
  const byICalUID = new Map([[UID, old], [NEW_UID, made]]);
  const byExternalId = new Map([["evt1", old], ["newevt", made]]);

  it("resolves a week before the cut, still on the old event, to the parent", () => {
    const event = { eventId: "evt1_20261013T140000Z", recurringEventId: "evt1", iCalUID: UID };
    expect(matchMeetingForInstance(event, new Date("2026-10-13T14:00:00Z"), byICalUID, byExternalId, rows)).toBe(old);
  });

  it("resolves a week from the cut on, on the new event, to the continuation", () => {
    const event = { eventId: "newevt_20261027T160000Z", recurringEventId: "newevt", iCalUID: NEW_UID };
    expect(matchMeetingForInstance(event, new Date("2026-10-27T16:00:00Z"), byICalUID, byExternalId, rows)).toBe(made);
  });

  it("resolves the new event's week by its id when Google's copy carries no iCalUID", () => {
    const event = { eventId: "newevt_20261027T160000Z", recurringEventId: "newevt" };
    expect(matchMeetingForInstance(event, new Date("2026-10-27T16:00:00Z"), byICalUID, byExternalId, rows)).toBe(made);
  });

  it("never mixes the two rows, since they don't share a uid", () => {
    expect(lineageRowAt(old, rows, new Date("2026-10-27T16:00:00Z"))).toBe(old);
    expect(lineageRowAt(made, rows, new Date("2026-10-13T14:00:00Z"))).toBe(made);
  });
});

describe("matchMeetingForInstance", () => {
  const byICalUID = new Map([[UID, cont1]]);
  const byExternalId = new Map([["evt1", cont1]]);
  const instance = (iso: string) => ({ eventId: `evt1_${iso}`, recurringEventId: "evt1", iCalUID: UID });

  it("resolves a past instance of a continued series to the parent even though the id map points at the continuation", () => {
    expect(matchMeetingForInstance(instance("20261013T140000Z"), new Date("2026-10-13T14:00:00Z"), byICalUID, byExternalId, [parent, cont1])).toBe(parent);
    expect(matchMeetingForInstance(instance("20261027T150000Z"), new Date("2026-10-27T15:00:00Z"), byICalUID, byExternalId, [parent, cont1])).toBe(cont1);
  });

  it("returns null when nothing matches", () => {
    expect(matchMeetingForInstance({ eventId: "zzz" }, null, new Map(), new Map(), [])).toBeNull();
  });
});

describe("the calendar grid across a continuation", () => {
  const db = prisma as unknown as { scheduledMeeting: { findMany: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> } };

  const full = (r: Row, over: Record<string, unknown> = {}) => ({
    ...r,
    organizerId: "viewer",
    isCoreMeeting: false,
    meetingType: "Team",
    participantUserIds: [],
    createdAt: new Date("2026-08-01T00:00:00Z"),
    durationMinutes: 60,
    recurrenceRule: RULE,
    exceptions: [],
    notePages: [],
    whiteboardPage: null,
    timeEntries: [],
    googleEventOrigin: "Tracked",
    ...over,
  });

  const event = (iso: string): CalendarEvent =>
    ({
      eventId: `evt1_${iso}`,
      recurringEventId: "evt1",
      iCalUID: UID,
      calendarId: "primary",
      linkId: "l1",
      startIso: "2026-10-13T15:00:00.000Z",
      endIso: "2026-10-13T16:00:00.000Z",
      allDay: false,
      title: "Weekly sync",
      writable: false,
    }) as CalendarEvent;

  beforeEach(() => {
    vi.clearAllMocks();
    db.scheduledMeeting.update.mockResolvedValue({});
    db.scheduledMeeting.findMany.mockResolvedValue([
      full(parent, {
        recurrenceRule: "FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z",
        notePages: [{ id: "note-oct13", meetingOccurrenceStart: new Date("2026-10-13T14:00:00Z") }],
      }),
      full(cont1),
    ]);
  });

  it("shows a week before the cut under the parent with its note", async () => {
    const result = await meetingsForExternalEvents([event("20261013T150000Z")], "viewer", false, false);
    expect(result.get("evt1_20261013T150000Z")).toMatchObject({
      meetingId: "p",
      occurrenceStart: "2026-10-13T14:00:00.000Z",
      notePageId: "note-oct13",
    });
  });

  it("shows the week at the cut under the continuation", async () => {
    const ev = { ...event("20261020T150000Z"), startIso: "2026-10-20T15:00:00.000Z", endIso: "2026-10-20T16:00:00.000Z" };
    const result = await meetingsForExternalEvents([ev], "viewer", false, false);
    expect(result.get("evt1_20261020T150000Z")).toMatchObject({ meetingId: "c1", occurrenceStart: "2026-10-20T15:00:00.000Z" });
  });
});
