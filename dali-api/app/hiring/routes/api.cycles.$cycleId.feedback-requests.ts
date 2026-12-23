import type { Route } from "./+types/api.cycles.$cycleId.feedback-requests";
import { requireAuth } from "~/lib/auth";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { listFeedbackRequests } from "~/hiring/lib/feedback-requests.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const domainId = new URL(request.url).searchParams.get("domainId");
  const denied =
    (await requireCycleAccess(request, auth.user.sub, params.cycleId, domainId)) ??
    (await requireApiSignedOrForbidden(auth.user.sub, params.cycleId));
  if (denied) return denied;

  return Response.json({ requests: await listFeedbackRequests(params.cycleId, domainId) });
}
