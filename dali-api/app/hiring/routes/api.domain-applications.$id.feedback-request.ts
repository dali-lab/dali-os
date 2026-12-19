import type { Route } from "./+types/api.domain-applications.$id.feedback-request";
import { requireAuth } from "~/lib/auth";
import { requestFeedback } from "~/hiring/lib/feedback-requests.server";

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });

  const result = await requestFeedback(auth.user.sub, params.id);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ requestedAt: result.requestedAt });
}
