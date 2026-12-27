import type { Route } from "./+types/api.reviews.$id.submit";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession } from "~/lib/auth";
import { isCycleAdmin, isDomainLeadForCycle } from "~/lib/roles";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { submitReview } from "~/hiring/lib/reviews.server";

export async function action({ request, params }: Route.ActionArgs) {
  const memberGate = await requireLabMemberSession(request);
  if (!memberGate.ok) return memberGate.response;
  const auth = memberGate.auth;

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const review = await prisma.applicationReview.findUnique({
    where: { id: params.id },
    include: { cycleReviewer: true },
  });
  if (!review) {
    return Response.json({ error: "Review not found" }, { status: 404 });
  }
  if (review.submittedAt) {
    return Response.json({ error: "Review already submitted" }, { status: 409 });
  }

  const gate = await requireApiSignedOrForbidden(
    auth.user.sub,
    review.cycleReviewer.applicationCycleId,
  );
  if (gate) return gate;

  const isOwner = review.cycleReviewer.userId === auth.user.sub;
  const isLead = await isDomainLeadForCycle(
    auth.user.sub,
    review.cycleReviewer.applicationCycleId,
  );
  const isHL = await isCycleAdmin(auth.user.sub, review.cycleReviewer.applicationCycleId);
  if (!isOwner && !isLead && !isHL) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const updated = await submitReview({
    review,
    cycleId: review.cycleReviewer.applicationCycleId,
    reviewerUserId: review.cycleReviewer.userId,
    actorId: auth.user.sub,
    request,
  });

  return Response.json(updated);
}
