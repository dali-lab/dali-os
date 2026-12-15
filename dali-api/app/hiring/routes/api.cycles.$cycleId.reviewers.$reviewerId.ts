import type { Route } from "./+types/api.cycles.$cycleId.reviewers.$reviewerId";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireCoreOrDomainLead } from "~/lib/auth";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { removeReviewers, updateReviewerDomain } from "~/hiring/lib/cycle-roster.server";
import { withCors, handlePreflight } from "~/lib/cors";
import { idSchema, parseJson } from "~/lib/validate";

const PatchReviewerSchema = z.object({
  domainId: idSchema.optional(),
});

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const gate = await requireCoreOrDomainLead(request);
  if (!gate.ok) return gate.response;

  const existing = await prisma.cycleReviewer.findFirst({
    where: { id: params.reviewerId, applicationCycleId: params.cycleId },
    select: { domainId: true },
  });
  if (!existing) {
    return withCors(request, Response.json({ error: "Reviewer not found" }, { status: 404 }));
  }
  const denied = await requireCycleAccess(request, gate.auth.user.sub, params.cycleId!, existing.domainId);
  if (denied) return denied;

  if (request.method === "PATCH") {
    const body = await parseJson(request, PatchReviewerSchema);
    if (body instanceof Response) return withCors(request, body);
    if (body.domainId && body.domainId !== existing.domainId) {
      const deniedTarget = await requireCycleAccess(request, gate.auth.user.sub, params.cycleId!, body.domainId);
      if (deniedTarget) return deniedTarget;
    }
    const reviewer = await updateReviewerDomain({
      cycleId: params.cycleId!,
      reviewerId: params.reviewerId!,
      domainId: body.domainId,
      actorId: gate.auth.user.sub,
      request,
    });
    return withCors(request, Response.json(reviewer));
  }

  if (request.method === "DELETE") {
    // ApplicationReview FK to CycleReviewer is non-cascading (audit-bearing).
    // The confirm dialog already promises that any reviews this reviewer has
    // for this cycle will be deleted, so we cascade explicitly in a tx.
    let removed;
    try {
      removed = await removeReviewers({
        cycleId: params.cycleId!,
        where: { id: params.reviewerId },
        source: "manual",
        actorId: gate.auth.user.sub,
        deleteReviews: true,
        request,
      });
    } catch {
      return withCors(request, Response.json({ error: "Failed to remove reviewer" }, { status: 500 }));
    }
    if (removed.length === 0) {
      return withCors(request, Response.json({ error: "Reviewer not found" }, { status: 404 }));
    }
    return withCors(request, Response.json({ ok: true }));
  }

  return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
}
