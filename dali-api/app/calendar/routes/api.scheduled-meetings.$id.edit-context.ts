import type { Route } from "./+types/api.scheduled-meetings.$id.edit-context";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { meetingIsUpcoming, ownsGoogleEvent } from "~/calendar/lib/meeting-occurrences";
import { trackedEditAccess } from "~/calendar/lib/tracked-edit.server";
import { resolveUserTimeZone } from "~/lib/timezone";
import { assembleWorkingHours } from "~/calendar/lib/calendar-defaults";
import { loadParticipantOptions } from "~/calendar/lib/calendar-participants.server";
import { meetingNotesPlace } from "~/calendar/lib/meeting-notes-stream.server";

// Everything the Edit-meeting and Invite-people modals need, fetched on demand
// when one opens — the meeting's current fields plus the member/group directory
// for the guest picker. Kept off the Attendance loader so that page stays light.
export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: params.id! },
    select: {
      id: true,
      title: true,
      organizerId: true,
      status: true,
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      scopeType: true,
      scopeId: true,
      participantUserIds: true,
      optionalUserIds: true,
      guestEmails: true,
      externalEventId: true,
      googleEventOrigin: true,
      location: true,
      description: true,
      rooms: { select: { id: true } },
    },
  });
  if (!meeting || meeting.status === "Cancelled") {
    return withCors(request, Response.json({ error: "Not found" }, { status: 404 }));
  }
  if (meeting.organizerId !== auth.user.sub && !(await isCore(auth.user.sub, request))) {
    return forbidden(request);
  }

  // A one-off dragged on the grid keeps its original start as the key and the
  // new time on an exception, so Edit must open on the moved time.
  const moved =
    !meeting.recurrenceRule && meeting.selectedAt
      ? await prisma.meetingException.findUnique({
          where: {
            scheduledMeetingId_originalStart: { scheduledMeetingId: meeting.id, originalStart: meeting.selectedAt },
          },
          select: { overrideStart: true, overrideDurationMin: true, cancelled: true },
        })
      : null;
  const shownStart = moved && !moved.cancelled ? (moved.overrideStart ?? meeting.selectedAt) : meeting.selectedAt;
  const shownDuration = moved && !moved.cancelled ? (moved.overrideDurationMin ?? meeting.durationMinutes) : meeting.durationMinutes;

  // Per-guest RSVP, from this meeting's invite notifications — shown as a dot on
  // each chip in the editor's guest picker. Latest response per user wins.
  // The viewer's timezone + working hours feed the availability grid the
  // editor draws when the meeting has guests (same inputs the calendar loader
  // gives the create modal).
  const [{ users, groups, mentorPairs }, rsvpRows, viewerRow, whRows, notesPlace] = await Promise.all([
    loadParticipantOptions(request, auth.user.sub, [...meeting.participantUserIds, ...meeting.optionalUserIds]),
    prisma.notification.findMany({
      where: { scheduledMeetingId: params.id!, rsvp: { not: null } },
      select: { recipientUserId: true, rsvp: true },
      orderBy: { rsvpAt: "desc" },
    }),
    prisma.user.findUnique({ where: { id: auth.user.sub }, select: { timeZone: true } }),
    prisma.workingHoursDay.findMany({
      where: { userId: auth.user.sub },
      select: {
        id: true,
        dayOfWeek: true,
        startMinute: true,
        endMinute: true,
        location: true,
        enabled: true,
      },
    }),
    meetingNotesPlace(params.id!, auth.user.sub, request),
  ]);
  const access = ownsGoogleEvent(meeting) ? null : await trackedEditAccess(meeting.id, auth.user.sub);
  const { workingHours, hasPersisted } = assembleWorkingHours(whRows);
  const responsesByUserId: Record<string, "Accepted" | "Declined" | "Tentative"> = {};
  for (const r of rsvpRows) {
    if (r.rsvp && !(r.recipientUserId in responsesByUserId)) {
      responsesByUserId[r.recipientUserId] = r.rsvp;
    }
  }

  return withCors(
    request,
    Response.json({
      responsesByUserId,
      notes: notesPlace ? { count: notesPlace.count, path: notesPlace.folderPath || notesPlace.path } : null,
      meeting: {
        id: meeting.id,
        title: meeting.title,
        startTime: shownStart?.toISOString() ?? null,
        durationMinutes: shownDuration,
        recurrenceRule: meeting.recurrenceRule,
        location: meeting.location,
        description: meeting.description,
        roomIds: meeting.rooms.map((r) => r.id),
        scopeType: meeting.scopeType,
        groupId: meeting.scopeType === "Group" ? meeting.scopeId : null,
        participantUserIds: meeting.participantUserIds,
        optionalUserIds: meeting.optionalUserIds,
        guestEmails: meeting.guestEmails,
        // Email guests are invited through the Google event, so they can only
        // be added while one exists.
        googleSynced: meeting.externalEventId !== null,
        organizerId: meeting.organizerId,
        editLockedReason: access && !access.editable ? access.message : null,
        savesToGoogle: access?.editable === true,
        // Inviting to a finished meeting adds to the roster without sending an
        // invite; the invite modal says so.
        upcoming: meetingIsUpcoming(meeting, new Date()),
      },
      options: { users, groups, mentorPairs },
      viewer: {
        userId: auth.user.sub,
        timezone: resolveUserTimeZone(viewerRow),
        workingHours,
        workingHoursEnabled: hasPersisted,
      },
    }),
  );
}
