import type { Route } from "./+types/api.waitlist.$domainApplicationId.accept";
import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { acceptFromWaitlist } from "~/hiring/lib/waitlist.server";

export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const da = await prisma.domainApplication.findUnique({
    where: { id: params.domainApplicationId },
    select: { application: { select: { applicationCycleId: true } } },
  });
  if (!da) return Response.json({ error: "Waitlist entry not found" }, { status: 404 });
  const denied = await requireCycleAccess(request, auth.user.sub, da.application.applicationCycleId);
  if (denied) return denied;

  const result = await acceptFromWaitlist({
    domainApplicationId: params.domainApplicationId,
    actorId: auth.user.sub,
    request,
  });

  if (!result.ok) {
    const status =
      result.reason === "not-found"
        ? 404
        : result.reason === "no-email-binding"
          ? 409
          : 409;
    return Response.json({ error: result.message }, { status });
  }
  return Response.json(result, { status: 201 });
}
