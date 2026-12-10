import type { Route } from "./+types/api.scheduled-meetings.$id.notes";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { meetingNotesPlace } from "~/calendar/lib/meeting-notes-stream.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: params.id! },
    select: { organizerId: true, status: true },
  });
  if (!meeting || meeting.status === "Cancelled") {
    return withCors(request, Response.json({ error: "Not found" }, { status: 404 }));
  }
  if (meeting.organizerId !== auth.user.sub && !(await isCore(auth.user.sub, request))) {
    return forbidden(request);
  }

  const place = await meetingNotesPlace(params.id!, auth.user.sub, request);
  return withCors(
    request,
    Response.json({
      notes: place ? { count: place.count, path: place.folderPath || place.path } : null,
    }),
  );
}
