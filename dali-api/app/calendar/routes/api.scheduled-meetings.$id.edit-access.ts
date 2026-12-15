import type { Route } from "./+types/api.scheduled-meetings.$id.edit-access";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { ownsGoogleEvent } from "~/calendar/lib/meeting-occurrences";
import { trackedEditAccess } from "~/calendar/lib/tracked-edit.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: params.id! },
    select: { id: true, organizerId: true, status: true, externalEventId: true, googleEventOrigin: true },
  });
  if (!meeting || meeting.status === "Cancelled") {
    return withCors(request, Response.json({ error: "Not found" }, { status: 404 }));
  }
  if (meeting.organizerId !== auth.user.sub && !(await isCore(auth.user.sub, request))) {
    return forbidden(request);
  }
  if (ownsGoogleEvent(meeting)) {
    return withCors(request, Response.json({ editable: true, message: "" }));
  }
  const access = await trackedEditAccess(meeting.id, auth.user.sub);
  return withCors(
    request,
    Response.json({ editable: access.editable, message: access.editable ? "" : access.message }),
  );
}
