import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    scheduledMeeting: { findUnique: vi.fn() },
    userCalendarLink: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabledForEveryone: vi.fn() }));
vi.mock("~/calendar/lib/fake-gcal.server", () => ({ fakeGcalEnabled: () => false, FAKE_GCAL_TOKEN: "fake" }));
vi.mock("~/calendar/lib/general-calendar", () => ({
  generalCalendarId: vi.fn(),
  generalCalendarName: vi.fn(() => "the Lab Calendar"),
  isGeneralCalendarEvent: vi.fn(),
}));
vi.mock("~/calendar/lib/google-event-reads.server", async () => {
  const actual = await vi.importActual<typeof import("~/calendar/lib/google-event-reads.server")>(
    "~/calendar/lib/google-event-reads.server",
  );
  return { ...actual, readEventForLink: vi.fn(), readCalendarAccessRole: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { isFeatureEnabledForEveryone } from "~/lib/feature-flags.server";
import { generalCalendarId, isGeneralCalendarEvent } from "~/calendar/lib/general-calendar";
import {
  GoogleReadError,
  readCalendarAccessRole,
  readEventForLink,
  type GoogleEventView,
} from "~/calendar/lib/google-event-reads.server";
import {
  ACCESS_CACHE_MS,
  clearTrackedAccessCache,
  trackedBlockedMessages,
  trackedEditAccess,
} from "~/calendar/lib/tracked-edit.server";

const db = prisma as unknown as {
  scheduledMeeting: { findUnique: ReturnType<typeof vi.fn> };
  userCalendarLink: { findMany: ReturnType<typeof vi.fn> };
  user: { findMany: ReturnType<typeof vi.fn> };
};
const readEvent = vi.mocked(readEventForLink);
const readRole = vi.mocked(readCalendarAccessRole);

const GENERAL = "dali-general@group.calendar.google.com";

const meeting = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  organizerId: "u-org",
  participantUserIds: [],
  externalEventId: "evt1",
  iCalUID: "evt1@google.com",
  organizerCalendarLinkId: "tracker",
  organizerCalendarId: null,
  googleOrganizerEmail: "ada@example.edu",
  googleEventOrigin: "Tracked",
  ...over,
});

const view = (over: Partial<GoogleEventView> = {}): GoogleEventView => ({
  id: "evt1",
  iCalUID: "evt1@google.com",
  etag: null,
  status: "confirmed",
  updated: null,
  summary: "Sync",
  location: null,
  description: null,
  recurrence: [],
  recurringEventId: null,
  start: new Date("2026-09-01T14:00:00Z"),
  end: new Date("2026-09-01T15:00:00Z"),
  allDay: false,
  timeZone: null,
  originalStart: null,
  organizerEmail: "ada@example.edu",
  organizerSelf: false,
  creatorEmail: null,
  guestsCanModify: false,
  continuation: null,
  attendeeEmails: [],
  optionalAttendeeEmails: [],
  ...over,
});

const link = (id: string, email: string) => ({ id, userId: "viewer", externalEmail: email });

beforeEach(() => {
  vi.resetAllMocks();
  clearTrackedAccessCache();
  vi.mocked(isFeatureEnabledForEveryone).mockResolvedValue(true);
  vi.mocked(generalCalendarId).mockReturnValue(GENERAL);
  vi.mocked(isGeneralCalendarEvent).mockImplementation((id) => id === GENERAL);
  db.scheduledMeeting.findUnique.mockResolvedValue(meeting());
  db.userCalendarLink.findMany.mockResolvedValue([link("mine", "me@example.edu")]);
  db.user.findMany.mockResolvedValue([]);
});

describe("trackedEditAccess", () => {
  it("allows the Google organizer, through their own link", async () => {
    readEvent.mockResolvedValue(view({ organizerEmail: "me@example.edu" }));

    expect(await trackedEditAccess("m1", "viewer")).toEqual({
      editable: true,
      linkId: "mine",
      calendarId: "primary",
      stored: false,
    });
  });

  it("allows the organizer marked as self on their copy", async () => {
    readEvent.mockResolvedValue(view({ organizerSelf: true }));

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({ editable: true });
  });

  it("allows a guest when the event lets guests modify it", async () => {
    readEvent.mockResolvedValue(view({ guestsCanModify: true, attendeeEmails: ["me@example.edu"] }));

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({ editable: true, linkId: "mine" });
  });

  it("allows a guest on their own calendar when the guest list is hidden but guests can modify", async () => {
    readEvent.mockResolvedValue(view({ guestsCanModify: true, attendeeEmails: null }));

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({ editable: true });
  });

  it("refuses a guest when guests can't modify, with the organizer named", async () => {
    readEvent.mockResolvedValue(view({ attendeeEmails: ["me@example.edu"] }));
    db.user.findMany.mockResolvedValue([
      { firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@example.edu", dartmouthEmail: null },
    ]);

    expect(await trackedEditAccess("m1", "viewer")).toEqual({
      editable: false,
      message: "Time, title and guests come from Ada Lovelace's Google Calendar. Ask Ada Lovelace to change them.",
    });
  });

  it("refuses someone who isn't on the guest list even when guests can modify", async () => {
    readEvent.mockResolvedValue(view({ guestsCanModify: true, attendeeEmails: ["other@example.edu"] }));

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({ editable: false });
  });

  it("allows a writer on the shared calendar the event lives on", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(
      meeting({ organizerCalendarId: "team@group.calendar.google.com", organizerCalendarLinkId: "mine" }),
    );
    readEvent.mockResolvedValue(view({ organizerEmail: "team@group.calendar.google.com" }));
    readRole.mockResolvedValue("writer");

    expect(await trackedEditAccess("m1", "viewer")).toEqual({
      editable: true,
      linkId: "mine",
      calendarId: "team@group.calendar.google.com",
      stored: true,
    });
    expect(readRole).toHaveBeenCalledWith({ linkId: "mine", calendarId: "team@group.calendar.google.com" });
  });

  it("refuses a reader on the shared calendar", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(
      meeting({ organizerCalendarId: "team@group.calendar.google.com", organizerCalendarLinkId: "mine" }),
    );
    readEvent.mockResolvedValue(view({ organizerEmail: "team@group.calendar.google.com" }));
    readRole.mockResolvedValue("reader");

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({ editable: false });
  });

  it("never asks for a calendar role when the copy isn't on the organizer's calendar", async () => {
    readEvent.mockResolvedValue(view());

    await trackedEditAccess("m1", "viewer");

    expect(readRole).not.toHaveBeenCalled();
  });

  it("allows a writer on the DALI General Calendar, which Google's sharing decides", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(
      meeting({ organizerCalendarId: GENERAL, googleOrganizerEmail: GENERAL }),
    );
    readEvent.mockResolvedValue(view({ organizerEmail: GENERAL }));
    readRole.mockResolvedValue("owner");

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({ editable: true, calendarId: GENERAL });
  });

  it("uses the General Calendar copy and never names a person for a reader there", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(
      meeting({ organizerCalendarId: GENERAL, googleOrganizerEmail: "core@example.edu" }),
    );
    readEvent.mockResolvedValue(view({ organizerEmail: GENERAL }));
    readRole.mockResolvedValue("reader");

    expect(await trackedEditAccess("m1", "viewer")).toEqual({
      editable: false,
      message: "Time, title and guests come from the Lab Calendar.",
    });
  });

  it("refuses with the other-calendar copy when the organizer is unknown", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(meeting({ googleOrganizerEmail: null }));
    readEvent.mockResolvedValue(view({ organizerEmail: null }));

    expect(await trackedEditAccess("m1", "viewer")).toEqual({
      editable: false,
      message: "Time, title and guests come from another Google Calendar.",
    });
  });

  it("falls back to the organizer's email when no member has it", async () => {
    readEvent.mockResolvedValue(view());

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({
      message: "Time, title and guests come from ada@example.edu's Google Calendar. Ask ada@example.edu to change them.",
    });
  });

  it("refuses when the event is cancelled in Google", async () => {
    readEvent.mockResolvedValue(view({ status: "cancelled", organizerSelf: true }));

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({ editable: false });
  });

  it("refuses when the viewer has no Google link, without reading anything", async () => {
    db.userCalendarLink.findMany.mockResolvedValue([]);

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({ editable: false });
    expect(readEvent).not.toHaveBeenCalled();
  });

  it("refuses without reading Google when the flag is off", async () => {
    vi.mocked(isFeatureEnabledForEveryone).mockResolvedValue(false);

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({ editable: false });
    expect(readEvent).not.toHaveBeenCalled();
  });

  it("treats an unreadable copy as not editable and tries the viewer's next link", async () => {
    db.userCalendarLink.findMany.mockResolvedValue([link("a", "a@example.edu"), link("b", "b@example.edu")]);
    readEvent.mockRejectedValueOnce(new GoogleReadError("forbidden", "no")).mockResolvedValueOnce(view({ organizerEmail: "b@example.edu" }));

    expect(await trackedEditAccess("m1", "viewer")).toMatchObject({ editable: true, linkId: "b" });
  });

  it("reads each link once within the cache window and again after it", async () => {
    readEvent.mockResolvedValue(view({ organizerSelf: true }));
    vi.useFakeTimers();
    try {
      await trackedEditAccess("m1", "viewer");
      await trackedEditAccess("m1", "viewer");
      expect(readEvent).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(ACCESS_CACHE_MS + 1);
      await trackedEditAccess("m1", "viewer");
      expect(readEvent).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("caches a refusal too, so a blocked viewer doesn't hit Google on every load", async () => {
    readEvent.mockResolvedValue(view());

    await trackedEditAccess("m1", "viewer");
    await trackedEditAccess("m1", "viewer");

    expect(readEvent).toHaveBeenCalledTimes(1);
  });

  it("is blocked for a meeting that doesn't exist", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(null);

    expect(await trackedEditAccess("gone", "viewer")).toMatchObject({ editable: false });
  });
});

describe("trackedBlockedMessages", () => {
  it("looks up every organizer in one query", async () => {
    db.user.findMany.mockResolvedValue([]);

    await trackedBlockedMessages([
      { id: "a", organizerCalendarId: null, googleOrganizerEmail: "x@example.edu" },
      { id: "b", organizerCalendarId: null, googleOrganizerEmail: "y@example.edu" },
    ]);

    expect(db.user.findMany).toHaveBeenCalledTimes(1);
  });

  it("skips the lookup for General Calendar events", async () => {
    await trackedBlockedMessages([{ id: "a", organizerCalendarId: GENERAL, googleOrganizerEmail: "x@example.edu" }]);

    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});
