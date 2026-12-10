import type { Route } from "./+types/api.scheduled-meetings.$id.cancel";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { prisma } from "~/lib/db.server";
import { cancelScheduledMeeting } from "~/calendar/lib/scheduled-meeting.server";
import { cancelsInGoogle } from "~/calendar/lib/tracked-cancel.server";
import { googleInstanceId } from "~/calendar/lib/meeting-occurrences";

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isLabMemberSession(auth, request)))
    return forbidden(request);

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const body = (await request.json().catch(() => null)) as { scope?: unknown; occurrenceStart?: unknown; stopTracking?: unknown } | null;
  const scope = body?.scope;
  if (scope !== undefined && scope !== "this" && scope !== "following" && scope !== "all") {
    return withCors(request, Response.json({ error: "Unknown scope" }, { status: 400 }));
  }
  const occurrenceStart = typeof body?.occurrenceStart === "string" ? body.occurrenceStart : undefined;
  if (occurrenceStart && Number.isNaN(Date.parse(occurrenceStart))) {
    return withCors(request, Response.json({ error: "Invalid occurrenceStart" }, { status: 400 }));
  }

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: params.id! },
    select: { id: true, externalEventId: true, googleEventOrigin: true },
  });
  const inGoogle = meeting ? await cancelsInGoogle(meeting, auth.user.sub, body?.stopTracking === true) : false;
  const result = await cancelScheduledMeeting(params.id!, auth.user.sub, {
    allowCore: true,
    ...(scope ? { scope } : {}),
    ...(occurrenceStart ? { occurrenceStart } : {}),
    ...(inGoogle
      ? {
          inGoogle: true,
          ...(meeting?.externalEventId && occurrenceStart
            ? { occurrenceEventId: googleInstanceId(meeting.externalEventId, new Date(occurrenceStart)) }
            : {}),
        }
      : {}),
  });
  if (!result.ok) {
    return withCors(request, Response.json({ error: result.error }, { status: result.status }));
  }

  return withCors(
    request,
    Response.json({ ok: true, alreadyCancelled: result.alreadyCancelled }),
  );
}
