import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/calendar/lib/google-calendar.server", () => ({
  updateGoogleAttendeeRsvp: vi.fn(),
  respondToGoogleEventAsSelf: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { respondToGoogleEventAsSelf, updateGoogleAttendeeRsvp } from "~/calendar/lib/google-calendar.server";
import { pushMeetingRsvpToGoogle } from "~/calendar/lib/meeting-rsvp.server";

const linkFindFirst = (prisma as unknown as { userCalendarLink: { findFirst: ReturnType<typeof vi.fn> } }).userCalendarLink.findFirst;

const created = {
  externalEventId: "gcal-master",
  organizerCalendarLinkId: "org-link",
  organizerCalendarId: "team@group.calendar.google.com",
  googleEventOrigin: "Created" as const,
};
const tracked = { ...created, googleEventOrigin: "Tracked" as const };
const call = { userId: "u1", attendeeEmail: "ada@example.edu", response: "accepted" as const };

beforeEach(() => {
  vi.resetAllMocks();
  linkFindFirst.mockResolvedValue({ id: "own-link" });
});

describe("pushMeetingRsvpToGoogle", () => {
  it("writes a DALI-created meeting's answer through the organizer's link on the organizer's calendar", async () => {
    expect(await pushMeetingRsvpToGoogle({ meeting: created, ...call })).toBeNull();

    expect(updateGoogleAttendeeRsvp).toHaveBeenCalledWith({
      linkId: "org-link",
      calendarId: "team@group.calendar.google.com",
      eventId: "gcal-master",
      attendeeEmail: "ada@example.edu",
      response: "accepted",
    });
    expect(respondToGoogleEventAsSelf).not.toHaveBeenCalled();
  });

  it("treats a legacy row with no origin as DALI-created", async () => {
    await pushMeetingRsvpToGoogle({ meeting: { ...created, googleEventOrigin: null }, ...call });
    expect(updateGoogleAttendeeRsvp).toHaveBeenCalled();
  });

  it("leaves the calendar id unset when the meeting has none", async () => {
    await pushMeetingRsvpToGoogle({ meeting: { ...created, organizerCalendarId: null }, ...call });
    expect(vi.mocked(updateGoogleAttendeeRsvp).mock.calls[0]![0].calendarId).toBeUndefined();
  });

  it("answers a tracked meeting on the responder's own link, never through the tracker's", async () => {
    expect(await pushMeetingRsvpToGoogle({ meeting: tracked, ...call })).toBeNull();

    expect(linkFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u1", provider: "Google", enabled: true } }));
    expect(respondToGoogleEventAsSelf).toHaveBeenCalledWith({
      linkId: "own-link",
      eventId: "gcal-master",
      response: "accepted",
    });
    expect(updateGoogleAttendeeRsvp).not.toHaveBeenCalled();
  });

  it("skips the Google write for a tracked meeting when the responder has no calendar linked", async () => {
    linkFindFirst.mockResolvedValue(null);

    expect(await pushMeetingRsvpToGoogle({ meeting: tracked, ...call })).toBeNull();
    expect(respondToGoogleEventAsSelf).not.toHaveBeenCalled();
    expect(updateGoogleAttendeeRsvp).not.toHaveBeenCalled();
  });

  it("does not report a tracked meeting that isn't on the responder's calendar or lists them as no guest", async () => {
    vi.mocked(respondToGoogleEventAsSelf).mockRejectedValueOnce(new Error("Google events.get failed (404): Not Found"));
    expect(await pushMeetingRsvpToGoogle({ meeting: tracked, ...call })).toBeNull();

    const notGuest = new Error("not a guest");
    notGuest.name = "NotAGuestError";
    vi.mocked(respondToGoogleEventAsSelf).mockRejectedValueOnce(notGuest);
    expect(await pushMeetingRsvpToGoogle({ meeting: tracked, ...call })).toBeNull();
  });

  it("returns Google's failure message for other errors", async () => {
    vi.mocked(updateGoogleAttendeeRsvp).mockRejectedValueOnce(new Error("Google events.patch failed (500): boom"));
    expect(await pushMeetingRsvpToGoogle({ meeting: created, ...call })).toBe("Google events.patch failed (500): boom");

    vi.mocked(respondToGoogleEventAsSelf).mockRejectedValueOnce(new Error("Google events.patch failed (500): boom"));
    expect(await pushMeetingRsvpToGoogle({ meeting: tracked, ...call })).toBe("Google events.patch failed (500): boom");
  });

  it("does nothing for a meeting with no Google event, or a created one with no organizer link or email", async () => {
    await pushMeetingRsvpToGoogle({ meeting: { ...created, externalEventId: null }, ...call });
    await pushMeetingRsvpToGoogle({ meeting: { ...created, organizerCalendarLinkId: null }, ...call });
    await pushMeetingRsvpToGoogle({ meeting: created, ...call, attendeeEmail: null });

    expect(updateGoogleAttendeeRsvp).not.toHaveBeenCalled();
    expect(respondToGoogleEventAsSelf).not.toHaveBeenCalled();
  });
});
