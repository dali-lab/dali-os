import { prisma } from "~/lib/db.server";
import { respondToGoogleEventAsSelf, updateGoogleAttendeeRsvp } from "~/calendar/lib/google-calendar.server";
import { ownsGoogleEvent } from "~/calendar/lib/meeting-occurrences";

type RsvpResponse = "accepted" | "declined" | "tentative";

type RsvpMeeting = {
  externalEventId: string | null;
  organizerCalendarLinkId: string | null;
  organizerCalendarId: string | null;
  googleEventOrigin: "Created" | "Tracked" | null;
};

const isNotAGuest = (err: unknown): boolean => err instanceof Error && err.name === "NotAGuestError";
const isGoogleNotFound = (err: unknown): boolean => err instanceof Error && /\(404\)/.test(err.message);

/**
 * Pushes a member's answer to the Google event behind a meeting. DALI-created
 * events take the answer through the organizer's link on the organizer's
 * calendar. A tracked event isn't DALI's to edit, so the answer goes on the
 * member's own copy instead, and is skipped when they have none.
 */
export async function pushMeetingRsvpToGoogle(input: {
  meeting: RsvpMeeting;
  userId: string;
  attendeeEmail: string | null;
  response: RsvpResponse;
}): Promise<string | null> {
  const { meeting, userId, attendeeEmail, response } = input;
  if (!meeting.externalEventId) return null;
  const owned = ownsGoogleEvent(meeting);
  try {
    if (owned) {
      if (!meeting.organizerCalendarLinkId || !attendeeEmail) return null;
      await updateGoogleAttendeeRsvp({
        linkId: meeting.organizerCalendarLinkId,
        calendarId: meeting.organizerCalendarId ?? undefined,
        eventId: meeting.externalEventId,
        attendeeEmail,
        response,
      });
      return null;
    }
    const ownLink = await prisma.userCalendarLink.findFirst({
      where: { userId, provider: "Google", enabled: true },
      orderBy: { primary: "desc" },
      select: { id: true },
    });
    if (!ownLink) return null;
    await respondToGoogleEventAsSelf({ linkId: ownLink.id, eventId: meeting.externalEventId, response });
    return null;
  } catch (err) {
    if (isNotAGuest(err) || (!owned && isGoogleNotFound(err))) return null;
    return err instanceof Error ? err.message : "Google RSVP push failed";
  }
}
