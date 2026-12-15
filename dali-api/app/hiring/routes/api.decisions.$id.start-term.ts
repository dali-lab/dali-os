import type { Route } from "./+types/api.decisions.$id.start-term";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { setApplicationStartTerm } from "~/hiring/lib/start-terms.server";

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  const decision = await prisma.decision.findUnique({
    where: { id: params.id },
    select: {
      domainApplication: {
        select: { application: { select: { userId: true, applicationCycleId: true } } },
      },
    },
  });
  if (!decision) return Response.json({ error: "Decision not found" }, { status: 404 });
  const { userId, applicationCycleId } = decision.domainApplication.application;

  const denied = await requireCycleAccess(request, auth.user.sub, applicationCycleId);
  if (denied) return denied;

  const gate = await requireApiSignedOrForbidden(auth.user.sub, applicationCycleId);
  if (gate) return gate;

  const form = await request.formData();
  const result = await setApplicationStartTerm({
    userId,
    cycleId: applicationCycleId,
    termId: String(form.get("termId") ?? ""),
    actorId: auth.user.sub,
    request,
  });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ startTermId: result.startTermId });
}
