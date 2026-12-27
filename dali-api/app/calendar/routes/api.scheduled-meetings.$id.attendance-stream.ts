import type { Route } from "./+types/api.scheduled-meetings.$id.attendance-stream";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { busEventStream } from "~/lib/sse.server";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { attendanceTopic } from "~/calendar/lib/attendance-events.server";

const SYNC_MS = 60_000;

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: params.id },
    select: { id: true, organizerId: true, projectId: true },
  });
  if (!meeting) return new Response("Not found", { status: 404 });
  const caps = await getAttendanceCaps(auth, meeting, { request });
  if (!caps.canMark) return forbidden(request);

  return busEventStream(request, [attendanceTopic(meeting.id)], { syncMs: SYNC_MS });
}
