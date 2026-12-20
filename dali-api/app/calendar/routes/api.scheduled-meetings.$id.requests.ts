import type { Route } from "./+types/api.scheduled-meetings.$id.requests";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { isCore } from "~/lib/roles";
import { parseOccurrenceParam } from "~/calendar/lib/meeting-occurrences";
import { resolveMeetingOccurrence } from "~/calendar/lib/meeting-roster.server";
import {
  EXCUSE_REASON_MAX,
  createExcuseRequest,
  excuseRequestsFor,
  excuseResultResponse,
  withdrawExcuseRequest,
} from "~/calendar/lib/excuse-requests.server";

const BodySchema = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("create"),
    occurrenceStart: z.string().optional(),
    reason: z.string().max(EXCUSE_REASON_MAX * 2),
  }),
  z.object({ intent: z.literal("withdraw"), requestId: z.string().min(1) }),
]);

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      organizerId: true,
      participantUserIds: true,
      selectedAt: true,
      createdAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      externalEventId: true,
    },
  });
  if (!meeting) return Response.json({ error: "Not found" }, { status: 404 });
  const viewerId = auth.user.sub;
  const canDecide = meeting.organizerId === viewerId || (await isCore(viewerId, request));
  if (!canDecide && !meeting.participantUserIds.includes(viewerId)) return forbidden(request);

  const occ = await resolveMeetingOccurrence(
    meeting,
    parseOccurrenceParam(new URL(request.url).searchParams.get("occurrence")),
  );
  const requests = await excuseRequestsFor({
    meetingId: meeting.id,
    occurrenceStart: occ.originalStart,
    viewerId,
    canDecide,
  });
  return Response.json({ ...requests, canDecide });
}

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

  const result =
    body.intent === "create"
      ? await createExcuseRequest({
          meetingId: params.id,
          occurrenceStart: parseOccurrenceParam(body.occurrenceStart),
          userId: auth.user.sub,
          reason: body.reason,
        })
      : await withdrawExcuseRequest({ meetingId: params.id, requestId: body.requestId, userId: auth.user.sub });
  return withCors(request, excuseResultResponse(result));
}
