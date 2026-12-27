import type { Route } from "./+types/api.scheduled-meetings.$id.attendance";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { setAttendanceStatus } from "~/calendar/lib/attendance-write.server";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { attendanceResultResponse } from "~/calendar/lib/attendance-response.server";
import { ABSENCE_NOTE_MAX } from "~/components/AbsenceNoteButton";
import { parseOccurrenceParam, tracksAttendance } from "~/calendar/lib/meeting-occurrences";

const StatusParam = z.enum(["here", "absent", "excused"]);
const STATUS = { here: "Here", absent: "Absent", excused: "Excused" } as const;

const BodySchema = z
  .object({
    userId: z.string().min(1),
    present: z.boolean().optional(),
    status: StatusParam.nullable().optional(),
    late: z.boolean().optional(),
    arrivedAt: z.string().datetime().nullable().optional(),
    note: z.string().max(ABSENCE_NOTE_MAX).nullable().optional(),
    reason: z.string().max(ABSENCE_NOTE_MAX).nullable().optional(),
    expectedStatus: StatusParam.nullable().optional(),
    occurrence: z.string().optional(),
    occurrenceStart: z.string().optional(),
  })
  .refine((b) => b.present !== undefined || b.status !== undefined || b.late !== undefined || b.note !== undefined, {
    message: "Nothing to change",
  });

const toStatus = (s: z.infer<typeof StatusParam> | null) => (s === null ? null : STATUS[s]);

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const body = await parseJson(request, BodySchema);
  if (body instanceof Response) return withCors(request, body);

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      organizerId: true,
      projectId: true,
      meetingType: true,
      notebookId: true,
      attendanceMode: true,
      participantUserIds: true,
    },
  });
  if (!meeting || !tracksAttendance(meeting)) {
    return withCors(request, Response.json({ error: "Not found" }, { status: 404 }));
  }

  const caps = await getAttendanceCaps(auth, meeting, { request });
  if (!caps.canMark) return forbidden(request);

  const status =
    body.status !== undefined ? toStatus(body.status) : body.present !== undefined ? (body.present ? "Here" : null) : undefined;
  const result = await setAttendanceStatus({
    meetingId: meeting.id,
    occurrenceStart: parseOccurrenceParam(body.occurrenceStart ?? body.occurrence),
    userId: body.userId,
    status,
    late: body.late,
    arrivedAt: body.arrivedAt === undefined ? undefined : body.arrivedAt ? new Date(body.arrivedAt) : null,
    note: body.note,
    reason: body.reason,
    expectedStatus: body.expectedStatus === undefined ? undefined : toStatus(body.expectedStatus),
    actorId: auth.user.sub,
    actorIsCoreOrAdmin: caps.isCoreOrAdmin,
    source: "Marker",
  });
  return withCors(request, attendanceResultResponse(result, { viewerId: auth.user.sub, canSeeTimes: caps.canSeeTimes }));
}
