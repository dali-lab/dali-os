import type { Route } from "./+types/api.domain-applications.$id.reviews";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { parseJson, idSchema } from "~/lib/validate";
import { applicationContextAccess } from "~/hiring/lib/application-full-context.server";
import { maskForViewer } from "~/hiring/lib/blind-review.server";
import { maskProse } from "~/hiring/lib/blind-answers";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { createReviews } from "~/hiring/lib/reviews.server";

const CreateReviewSchema = z.object({
  cycleReviewerId: idSchema,
});

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const domainApp = await prisma.domainApplication.findUnique({
    where: { id: params.id },
    select: { domainId: true, application: { select: { applicationCycleId: true, userId: true } } },
  });
  if (!domainApp) return Response.json({ error: "Not found" }, { status: 404 });
  const access = await applicationContextAccess(
    auth.user.sub,
    domainApp,
    request,
  );
  if (!access.ok) return Response.json({ error: "Forbidden" }, { status: 403 });

  const gate = await requireApiSignedOrForbidden(
    auth.user.sub,
    domainApp.application.applicationCycleId,
  );
  if (gate) return gate;

  const reviews = await prisma.applicationReview.findMany({
    where: {
      domainApplicationId: params.id,
      ...(access.canSeeLeadsOnly
        ? {}
        : { OR: [{ submittedAt: { not: null } }, { cycleReviewer: { userId: auth.user.sub } }] }),
    },
    include: {
      cycleReviewer: {
        include: {
          user: { select: { firstName: true, lastName: true, daliEmail: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const mask = await maskForViewer({
    viewerId: auth.user.sub,
    cycleId: domainApp.application.applicationCycleId,
    domainApplicationId: params.id,
    applicantUserId: domainApp.application.userId,
    request,
  });
  return Response.json(mask ? maskProse(reviews, mask) : reviews);
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const body = await parseJson(request, CreateReviewSchema);
  if (body instanceof Response) return body;
  const { cycleReviewerId } = body;

  const domainApp = await prisma.domainApplication.findUniqueOrThrow({
    where: { id: params.id },
    include: {
      application: true,
      domain: { select: { id: true } },
    },
  });

  // Refuse to assign reviewers to a domain the applicant deselected — the
  // record only persists to preserve answers in case they re-select.
  if (!domainApp.selected) {
    return Response.json({ error: "Cannot assign reviewer to a deselected domain application" }, { status: 409 });
  }

  // DomainApplication.domainId is the authoritative domain reference for both
  // Standard and Fellowship cycles.
  const domainId = domainApp.domainId ?? domainApp.domain?.id;
  if (!domainId) {
    return Response.json({ error: "Domain application is linked to a non-domain challenge version" }, { status: 500 });
  }

  const gate = await requireApiSignedOrForbidden(
    auth.user.sub,
    domainApp.application.applicationCycleId,
  );
  if (gate) return gate;

  const denied = await requireCycleAccess(
    request,
    auth.user.sub,
    domainApp.application.applicationCycleId,
    domainId,
  );
  if (denied) return denied;

  const cycle = await prisma.applicationCycle.findUniqueOrThrow({
    where: { id: domainApp.application.applicationCycleId },
  });
  if (!cycle.generalRubricVersionId) {
    return Response.json({ error: "A general application rubric must be set before assigning reviewers to applications" }, { status: 400 });
  }

  // The per-domain rubric scores the challenge, so only cycles with challenges
  // need one; the rest review against the general rubric alone.
  if (cycle.hasChallenges) {
    const domainCycle = await prisma.domainApplicationCycle.findUnique({
      where: { domainId_applicationCycleId: { domainId, applicationCycleId: cycle.id } },
    });
    if (!domainCycle?.rubricVersionId) {
      return Response.json({ error: "A domain rubric must be set before assigning reviewers to applications in this domain" }, { status: 400 });
    }
  }

  const [review] = await createReviews({
    cycleId: cycle.id,
    actorId: auth.user.sub,
    source: "manual",
    rows: [{ domainApplicationId: params.id, cycleReviewerId }],
    request,
  });

  return Response.json(review, { status: 201 });
}
