import type { Route } from "./+types/api.cycles.$cycleId.reviewers";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, requireCoreOrDomainLead, forbidden } from "~/lib/auth";
import { hasCycleAccess } from "~/lib/roles";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { addReviewers } from "~/hiring/lib/cycle-roster.server";
import { setCycleDomain } from "~/hiring/lib/cycle-domain.server";
import { HIRING_STAFF_USER_SELECT } from "~/hiring/lib/user-shapes";
import { withCors, handlePreflight } from "~/lib/cors";
import { idSchema, parseJson } from "~/lib/validate";

const CreateReviewerSchema = z.object({
  userId: idSchema,
  domainId: idSchema,
});

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  if (!(await hasCycleAccess(auth.user.sub, params.cycleId!)))
    return forbidden(request);

  const reviewers = await prisma.cycleReviewer.findMany({
    where: { applicationCycleId: params.cycleId },
    include: {
      user: { select: HIRING_STAFF_USER_SELECT },
      domain: true,
    },
  });

  return withCors(request, Response.json(reviewers));
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const gate = await requireCoreOrDomainLead(request);
  if (!gate.ok) return gate.response;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const body = await parseJson(request, CreateReviewerSchema);
  if (body instanceof Response) return withCors(request, body);
  const { userId, domainId } = body;

  const denied = await requireCycleAccess(request, gate.auth.user.sub, params.cycleId!, domainId);
  if (denied) return denied;

  // Ensure domain is linked to cycle
  await setCycleDomain({
    cycleId: params.cycleId!,
    domainId,
    data: {},
    actorId: gate.auth.user.sub,
    request,
  });

  const [created] = await addReviewers({
    cycleId: params.cycleId!,
    rows: [{ userId, domainId }],
    source: "manual",
    actorId: gate.auth.user.sub,
    skipDuplicates: false,
    request,
  });
  const reviewer = await prisma.cycleReviewer.findUniqueOrThrow({
    where: { id: created!.id },
    include: { user: { select: HIRING_STAFF_USER_SELECT }, domain: true },
  });

  return withCors(request, Response.json(reviewer, { status: 201 }));
}
