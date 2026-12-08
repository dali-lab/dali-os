import type { Route } from "./+types/api.scheduled-meetings.$id.cancel";
import { requireAuth, forbidden, isNonMember } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { cancelScheduledMeeting } from "~/calendar/lib/scheduled-meeting.server";

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (await isNonMember(auth, request))
    return forbidden(request);

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const body = (await request.json().catch(() => null)) as { scope?: unknown; occurrenceStart?: unknown } | null;
  const scope = body?.scope;
  if (scope !== undefined && scope !== "this" && scope !== "following" && scope !== "all") {
    return withCors(request, Response.json({ error: "Unknown scope" }, { status: 400 }));
  }
  const occurrenceStart = typeof body?.occurrenceStart === "string" ? body.occurrenceStart : undefined;
  if (occurrenceStart && Number.isNaN(Date.parse(occurrenceStart))) {
    return withCors(request, Response.json({ error: "Invalid occurrenceStart" }, { status: 400 }));
  }

  const result = await cancelScheduledMeeting(params.id!, auth.user.sub, {
    allowCore: true,
    ...(scope ? { scope } : {}),
    ...(occurrenceStart ? { occurrenceStart } : {}),
  });
  if (!result.ok) {
    return withCors(request, Response.json({ error: result.error }, { status: result.status }));
  }

  return withCors(
    request,
    Response.json({ ok: true, alreadyCancelled: result.alreadyCancelled }),
  );
}
