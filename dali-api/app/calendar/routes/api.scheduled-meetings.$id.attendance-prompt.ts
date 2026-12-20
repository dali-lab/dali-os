import type { Route } from "./+types/api.scheduled-meetings.$id.attendance-prompt";
import { z } from "zod";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { parseJson } from "~/lib/validate";
import { parseOccurrenceParam } from "~/calendar/lib/meeting-occurrences";
import {
  attendancePromptPayload,
  claimAttendancePrompt,
  loadPromptContext,
  type PromptContextResult,
} from "~/calendar/lib/attendance-prompt.server";

const BodySchema = z.object({ occurrence: z.string().optional() });

function contextError(result: Exclude<PromptContextResult, { kind: "ok" }>, request: Request): Response {
  if (result.kind === "forbidden") return forbidden(request);
  if (result.kind === "self_check_in") {
    return Response.json({ error: "This meeting uses self check-in" }, { status: 409 });
  }
  return Response.json({ error: "Not found" }, { status: 404 });
}

async function authorize(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) return { response: auth.response } as const;
  if (!(await isLabMemberSession(auth, request))) return { response: forbidden(request) } as const;
  return { auth } as const;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const gate = await authorize(request);
  if ("response" in gate) return gate.response;
  const occurrence = parseOccurrenceParam(new URL(request.url).searchParams.get("occurrence"));
  const result = await loadPromptContext(gate.auth, params.id, occurrence, request);
  if (result.kind !== "ok") return contextError(result, request);
  return Response.json(await attendancePromptPayload(result.ctx, gate.auth.user.sub));
}

export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const gate = await authorize(request);
  if ("response" in gate) return gate.response;
  const body = await parseJson(request, BodySchema);
  if (body instanceof Response) return body;
  const result = await loadPromptContext(gate.auth, params.id, parseOccurrenceParam(body.occurrence), request);
  if (result.kind !== "ok") return contextError(result, request);

  const claim = await claimAttendancePrompt(result.ctx, gate.auth.user.sub);
  switch (claim.kind) {
    case "claimed":
      return Response.json({ claimed: true });
    case "too_early":
      return Response.json({ claimed: false, reason: "too_early", askAt: claim.askAt.toISOString() }, { status: 425 });
    default:
      return Response.json({ claimed: false, reason: claim.kind });
  }
}
