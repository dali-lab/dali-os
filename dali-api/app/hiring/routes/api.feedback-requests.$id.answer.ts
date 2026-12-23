import type { Route } from "./+types/api.feedback-requests.$id.answer";
import { requireAuth } from "~/lib/auth";
import { fullName } from "~/lib/display";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { findFeedbackRequestScope, markFeedbackAnswered } from "~/hiring/lib/feedback-requests.server";

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });

  const scope = await findFeedbackRequestScope(params.id);
  if (!scope) return Response.json({ error: "Feedback request not found" }, { status: 404 });
  const denied = await requireCycleAccess(request, auth.user.sub, scope.cycleId, scope.domainId);
  if (denied) return denied;
  if (scope.answeredAt) return Response.json({ error: "Already marked answered" }, { status: 409 });

  const updated = await markFeedbackAnswered(params.id, auth.user.sub);
  return Response.json({
    answeredAt: updated.answeredAt!.toISOString(),
    answeredByName: updated.answeredBy ? fullName(updated.answeredBy) || null : null,
  });
}
