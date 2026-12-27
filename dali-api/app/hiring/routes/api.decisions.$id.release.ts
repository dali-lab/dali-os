import type { Route } from "./+types/api.decisions.$id.release";
import { prisma } from "~/lib/db.server";
import { requireAuth, hasLabMemberRecord } from "~/lib/auth";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { releaseSlot } from "~/hiring/lib/email-variables";
import { FIRST_INTERVIEW_ROUND_ID, findInterviewRound, parseTimeline } from "~/hiring/lib/cycle-timeline";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { applicantGroup } from "~/hiring/lib/applicant-groups.server";
import { AlreadyReleasedError, closedToDecisionsReason, DecisionReplacedError, releaseDecision } from "~/hiring/lib/decisions.server";
import { getHiringEmail } from "~/hiring/lib/hiring-emails.server";
import {
  credentialTokensProblem,
  decisionEmailVars,
  decisionEmailVarsProblem,
} from "~/hiring/lib/decision-email-vars";
import { startTermCodeFor } from "~/hiring/lib/start-terms.server";

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  if (!(await hasLabMemberRecord(auth))) {
    return Response.json({ error: "Not a DALI member" }, { status: 403 });
  }

  const decision = await prisma.decision.findUnique({
    where: { id: params.id },
  });
  if (!decision) {
    return Response.json({ error: "Decision not found" }, { status: 404 });
  }
  const domainApp = await prisma.domainApplication.findUnique({
    where: { id: decision.domainApplicationId },
    include: {
      domain: { select: { id: true, name: true, displayName: true } },
      application: {
        include: {
          user: {
            select: {
              firstName: true,
              dartmouthEmail: true,
              daliEmail: true,
              netId: true,
            },
          },
          startTerm: { select: { code: true } },
          statusUpdates: { select: { newStatus: true, createdAt: true } },
          applicationCycle: {
            select: {
              applicants: true,
              timeline: true,
              offerRespondBy: true,
              waitlistRespondBy: true,
              termId: true,
              startTermIds: true,
              term: { select: { code: true } },
            },
          },
        },
      },
    },
  });
  if (!domainApp) {
    return Response.json(
          { error: "Domain application not found" },
          { status: 404 }
        );
  }
  const denied = await requireCycleAccess(request, auth.user.sub, domainApp.application.applicationCycleId);
  if (denied) return denied;

  if (decision.stage !== "Final") {
    return Response.json(
          { error: "Only Final decisions can be released" },
          { status: 409 }
        );
  }
  const closed = closedToDecisionsReason(domainApp);
  if (closed) return Response.json({ error: closed }, { status: 409 });

  // Resolve the target Domain via the direct relation (always set).
  const targetDomain = domainApp.domain ?? null;
  if (!targetDomain) {
    return Response.json(
      { error: "Domain application has no linked domain, so it can't be released." },
      { status: 409 },
    );
  }

  const gate = await requireApiSignedOrForbidden(
    auth.user.sub,
    domainApp.application.applicationCycleId,
  );
  if (gate) return gate;

  // The applicant group picks how decisions reach the applicant: email
  // (an email required) for Students and Interns, in-app (email optional) for
  // Lab members.
  const config = applicantGroup(
    domainApp.application.applicationCycle.applicants,
    domainApp.application.applicationCycleId,
  );
  const decisionChannel = config.decisionChannel;

  const round = findInterviewRound(
    parseTimeline(domainApp.application.applicationCycle.timeline),
    decision.interviewRoundId ?? FIRST_INTERVIEW_ROUND_ID,
  );
  const slot = releaseSlot(decision.type, (round?.index ?? 0) > 0);
  const binding = await getHiringEmail(slot);
  if (!binding && decisionChannel === "email") {
    return Response.json(
          {
            error: `There's no ${slot.slice("decision:".length)} email yet. Write one on the Setup tab before releasing.`,
          },
          { status: 409 }
        );
  }

  const cycle = domainApp.application.applicationCycle;
  const emailDates = {
    startTermCode:
      decision.type === "Accepted" ? await startTermCodeFor(domainApp.application, cycle) : null,
    offersStartTerms: cycle.startTermIds.length > 0,
    offerRespondBy: cycle.offerRespondBy ?? null,
    waitlistRespondBy: cycle.waitlistRespondBy ?? null,
  };
  if (binding) {
    const problem = decisionEmailVarsProblem(decision.type, emailDates, [
      binding.subject,
      binding.body,
    ]);
    if (problem) return Response.json({ error: problem }, { status: 409 });
    if (decision.type === "Accepted" && decisionChannel === "email") {
      const credsProblem = credentialTokensProblem([binding.body]);
      if (credsProblem) return Response.json({ error: credsProblem }, { status: 409 });
    }
  }
  const dateVars = decisionEmailVars(decision.type, emailDates);

  try {
    const released = await releaseDecision({
      decision,
      domainApp,
      targetDomain,
      config,
      slot,
      binding,
      dateVars,
      actorId: auth.user.sub,
      request,
    });
    return Response.json(released, { status: 201 });
  } catch (err) {
    if (err instanceof AlreadyReleasedError) {
      return Response.json(
        { error: "This decision has already been released.", alreadyReleased: true },
        { status: 409 },
      );
    }
    if (err instanceof DecisionReplacedError) {
      return Response.json({ error: err.message }, { status: 409 });
    }
    throw err;
  }
}
