import type { Route } from "./+types/api.scheduled-meetings.$id.requests.$requestId.decision";
import { z } from "zod";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { isCore } from "~/lib/roles";
import { decideExcuseRequest, excuseResultResponse } from "~/calendar/lib/excuse-requests.server";

const BodySchema = z.object({ decision: z.enum(["approve", "decline"]) });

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

  const result = await decideExcuseRequest({
    meetingId: params.id,
    requestId: params.requestId,
    decision: body.decision,
    actorId: auth.user.sub,
    actorIsCoreOrAdmin: await isCore(auth.user.sub, request),
  });
  return withCors(request, excuseResultResponse(result));
}
