import type { Route } from "./+types/api.scheduled-meetings.$id.check-in";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { markMeetingAttendance } from "~/calendar/lib/meeting-roster.server";
import { isWithinCheckInWindow } from "~/calendar/lib/meeting-occurrences";

// POST /api/scheduled-meetings/:id/check-in
//
// Self-serve attendance for events too large to check off by hand (e.g. an
// all-lab Group meeting) — an alternative to the organizer/Core-facing
// AttendanceChecklist toggle route for meetings created with
// attendanceMode: "SelfCheckIn". The QR code / link shown on the meeting-note
// page just deep-links here with the meeting id; there is no token/secret
// checked server-side — the real authentication is the caller's own session,
// so a userId is always taken from auth.user.sub, never from the request
// body, and this can never mark someone else present.

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      attendanceMode: true,
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      // The window is per-occurrence, so a rescheduled or cancelled sitting has
      // to be judged at its override time. See isWithinCheckInWindow.
      exceptions: {
        select: {
          originalStart: true,
          overrideStart: true,
          overrideDurationMin: true,
          cancelled: true,
        },
      },
    },
  });
  if (!meeting || meeting.attendanceMode !== "SelfCheckIn") {
    return withCors(request, Response.json({ error: "Not found" }, { status: 404 }));
  }
  if (!meeting.selectedAt) {
    return withCors(
      request,
      Response.json({ error: "This meeting doesn't have a scheduled time yet" }, { status: 400 }),
    );
  }

  if (!isWithinCheckInWindow(meeting, meeting.exceptions)) {
    return withCors(request, Response.json({ error: "Check-in window has closed" }, { status: 403 }));
  }

  // The window is open, so "now" is the occurrence being checked into.
  const result = await markMeetingAttendance(meeting.id, auth.user.sub, true, auth.user.sub, new Date());
  if (!result.ok) {
    return withCors(request, Response.json({ error: result.error }, { status: result.status }));
  }
  return withCors(request, Response.json({ ok: true }));
}
