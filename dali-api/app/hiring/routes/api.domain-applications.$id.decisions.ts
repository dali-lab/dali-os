import type { Route } from "./+types/api.domain-applications.$id.decisions";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden, hasLabMemberRecord } from "~/lib/auth";
import { createDecision, releasedOutcomeReason } from "~/hiring/lib/decisions.server";
import { isCycleAdmin, isDomainLeadForCycle, isLeadOfDomain } from "~/lib/roles";
import { parseJson } from "~/lib/validate";
import { applicationContextAccess } from "~/hiring/lib/application-full-context.server";
import { isLeadsOnlyDecision } from "~/hiring/lib/application-timeline";
import { maskForViewer } from "~/hiring/lib/blind-review.server";
import { maskProse } from "~/hiring/lib/blind-answers";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { nextInterviewRoundId, parseTimeline } from "~/hiring/lib/cycle-timeline";

const DecisionSchema = z.object({
  type: z.enum(["Rejected", "InvitedToInterview", "Accepted", "Waitlisted"]),
  stage: z.enum(["Draft", "Final"]),
  notes: z.string().max(5_000).optional(),
  waitlistRank: z.number().int().min(0).max(10_000).optional(),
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
  if (!access.ok) return forbidden(request);

  const gate = await requireApiSignedOrForbidden(
    auth.user.sub,
    domainApp.application.applicationCycleId,
  );
  if (gate) return gate;

  const all = await prisma.decision.findMany({
    where: { domainApplicationId: params.id },
    orderBy: { createdAt: "desc" },
    include: {
      madeBy: { select: { firstName: true, lastName: true } },
      parent: {
        include: { madeBy: { select: { firstName: true, lastName: true } } },
      },
    },
  });

  const decisions = access.canSeeLeadsOnly ? all : all.filter((d) => !isLeadsOnlyDecision(d));

  const mask = await maskForViewer({
    viewerId: auth.user.sub,
    cycleId: domainApp.application.applicationCycleId,
    domainApplicationId: params.id,
    applicantUserId: domainApp.application.userId,
    request,
  });
  return Response.json(mask ? maskProse(decisions, mask) : decisions);
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const body = await parseJson(request, DecisionSchema);
  if (body instanceof Response) return body;
  const { type, stage, notes, waitlistRank } = body;

  const da = await prisma.domainApplication.findUnique({
    where: { id: params.id },
    select: {
      domainId: true,
      application: { select: { applicationCycleId: true, applicationCycle: { select: { timeline: true } } } },
      interviews: { where: { status: "Completed" }, select: { interviewRoundId: true } },
      decisions: {
        where: { stage: "Released" },
        select: { type: true, interviewRoundId: true },
      },
    },
  });
  if (!da) return Response.json({ error: "Not found" }, { status: 404 });
  const gate = await requireApiSignedOrForbidden(
    auth.user.sub,
    da.application.applicationCycleId,
  );
  if (gate) return gate;

  if (!(await hasLabMemberRecord(auth))) {
    return Response.json({ error: "Not a DALI member" }, { status: 403 });
  }

  const hiringLead = await isCycleAdmin(auth.user.sub, da.application.applicationCycleId);
  // A domain lead decides for their OWN domain only: leading Design is no
  // warrant to write a decision on a Web application.
  const domainLead =
    (await isDomainLeadForCycle(auth.user.sub, da.application.applicationCycleId)) &&
    da.domainId != null &&
    (await isLeadOfDomain(auth.user.sub, da.domainId));
  if (!hiringLead && !domainLead) {
    return forbidden(request);
  }

  const outcome = da.decisions.find((d) => d.type === "Accepted" || d.type === "Rejected")?.type;
  if (outcome === "Accepted" || outcome === "Rejected") {
    return Response.json({ error: releasedOutcomeReason(outcome) }, { status: 409 });
  }

  const decision = await createDecision({
    cycleId: da.application.applicationCycleId,
    domainApplicationId: params.id!,
    actorId: auth.user.sub,
    type,
    stage,
    notes: notes ?? null,
    waitlistRank: waitlistRank ?? null,
    interviewRoundId:
      type === "InvitedToInterview"
        ? nextInterviewRoundId(
            parseTimeline(da.application.applicationCycle.timeline),
            new Set([...da.interviews, ...da.decisions].map((x) => x.interviewRoundId).filter((x) => x != null)),
          )
        : null,
    request,
  });

  return Response.json(decision, { status: 201 });
}
