import type { Route } from "./+types/api.pages.$id.move";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { moveItem, failureResponse } from "~/drive/lib/drive-items.server";
import { MovePageBodySchema, targetFromBody } from "~/drive/lib/drive-move-target";

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  const result = await moveItem({
    item: { type: "page", id: params.id! },
    userId: auth.user.sub,
    request,
    target: async () => {
      const body = await parseJson(request, MovePageBodySchema);
      return body instanceof Response ? body : targetFromBody(body);
    },
  });
  if (!result.ok) return withCors(request, failureResponse(result));
  return withCors(request, Response.json({ ok: true, clearedReceivers: result.clearedReceivers, from: result.from }));
}
