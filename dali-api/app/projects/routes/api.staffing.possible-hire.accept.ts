import type { Route } from "./+types/api.staffing.possible-hire.accept";
import { requireAuth, forbidden } from "~/lib/auth";
import { canManageStaffing } from "~/lib/roles";
import { withCors, handlePreflight } from "~/lib/cors";
import { prisma } from "~/lib/db.server";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { acceptFromWaitlist } from "~/hiring/lib/waitlist.server";
import { publishCycleChange } from "../lib/staffing-events.server";

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  if (!(await canManageStaffing(auth.user.sub, request))) {
    return forbidden(request);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
  }
  const o = (body ?? {}) as Record<string, unknown>;
  if (typeof o.cycleId !== "string" || typeof o.domainApplicationId !== "string") {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }

  const da = await prisma.domainApplication.findUnique({
    where: { id: o.domainApplicationId },
    select: { application: { select: { applicationCycleId: true } } },
  });
  if (!da) {
    return withCors(request, Response.json({ error: "Waitlist entry not found" }, { status: 404 }));
  }
  const denied = await requireCycleAccess(request, auth.user.sub, da.application.applicationCycleId);
  if (denied) return denied;

  const result = await acceptFromWaitlist({
    domainApplicationId: o.domainApplicationId,
    actorId: auth.user.sub,
    request,
    source: "staffing",
  });
  if (!result.ok) {
    const status = result.reason === "not-found" ? 404 : 409;
    return withCors(request, Response.json({ error: result.message }, { status }));
  }

  publishCycleChange(o.cycleId);
  return withCors(request, Response.json(result, { status: 201 }));
}
