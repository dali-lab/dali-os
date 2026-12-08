import type { Route } from "./+types/api.interviews.$id.location";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { hasCycleAccess } from "~/lib/roles";
import { parseJson } from "~/lib/validate";
// import { provisionZoomMeeting, deprovisionZoomMeeting } from "~/lib/zoom.server"; // S2S Zoom not configured yet
import { provisionInterviewMeet, deprovisionInterviewMeet, ensureInterviewMeetUrl } from "~/hiring/lib/interview-meet";
import { sendLocationChangeEmails } from "~/hiring/lib/interview-emails";
import { LocationChangeError, changeInterviewLocation } from "~/hiring/lib/interviews.server";

const LocationSchema = z.object({ roomId: z.string().nullable() });

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  if (request.method !== "PATCH") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const body = await parseJson(request, LocationSchema);
  if (body instanceof Response) return body;
  const { roomId } = body;

  const interview = await prisma.interview.findUnique({
    where: { id: params.id },
    include: { roomBooking: { select: { userId: true } } },
  });

  if (!interview) {
    return Response.json({ error: "Interview not found" }, { status: 404 });
  }

  if (!(await hasCycleAccess(auth.user.sub, interview.applicationCycleId))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  if (interview.status !== "Scheduled") {
    return Response.json(
      { error: "Can only change location of scheduled interviews" },
      { status: 400 },
    );
  }

  // Conflict check + update in one serializable transaction to prevent two
  // concurrent location changes from both passing the room-availability check.
  try {
    const updated = await changeInterviewLocation({ interview, roomId, actorId: auth.user.sub, request });

    // Provision or tear down the Google Meet link to match the new location,
    // then re-read so the response (and the location-change email) carry the
    // current join link. Both calls are best-effort no-ops when Meet is off.
    if (roomId === null) {
      await provisionInterviewMeet(interview.id);
    } else {
      await deprovisionInterviewMeet({ id: interview.id, calendarEventId: interview.calendarEventId });
    }
    const fresh = await prisma.interview.findUnique({
      where: { id: params.id },
      include: { room: { select: { id: true, name: true } } },
    });
    if (fresh && !fresh.roomId) fresh.videoUrl = await ensureInterviewMeetUrl(fresh);

    // Best-effort: notify applicant + interviewers of location change
    sendLocationChangeEmails(interview.id, interview.domainApplicationId).catch(() => {});

    return Response.json(fresh ?? updated);
  } catch (err) {
    if (err instanceof LocationChangeError) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
