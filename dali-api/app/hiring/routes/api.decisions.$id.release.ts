import type { Route } from "./+types/api.decisions.$id.release";
import { renderSlotMail } from "~/email/lib/template-mail.server";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { releaseSlot } from "~/hiring/lib/email-variables";
import { FIRST_INTERVIEW_ROUND_ID, findInterviewRound, parseTimeline } from "~/hiring/lib/cycle-timeline";
import { logAuditEvent } from "~/lib/audit";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { acceptanceEmailVars } from "~/members/lib/welcome.server";
import type { ProvisionResult } from "~/members/lib/provisioning.server";
import { applicantGroup, type AcceptContext } from "~/hiring/lib/applicant-groups.server";
import { notify } from "~/lib/notify.server";
import { getHiringEmail } from "~/hiring/lib/hiring-emails.server";
import {
  credentialTokensProblem,
  decisionEmailVars,
  decisionEmailVarsProblem,
} from "~/hiring/lib/decision-email-vars";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { startTermCodeFor } from "~/hiring/lib/start-terms.server";

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  if (!(await isCore(auth.user.sub))) {
    return Response.json(
          { error: "Only hiring leads can release decisions" },
          { status: 403 }
        );
  }

  const member = await prisma.dALIMember.findUnique({
    where: { userId: auth.user.sub },
  });
  if (!member) {
    return Response.json({ error: "Not a DALI member" }, { status: 403 });
  }

  const decision = await prisma.decision.findUnique({
    where: { id: params.id },
  });
  if (!decision) {
    return Response.json({ error: "Decision not found" }, { status: 404 });
  }
  if (decision.stage !== "Final") {
    return Response.json(
          { error: "Only Final decisions can be released" },
          { status: 409 }
        );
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

  // Resolve the target Domain via the direct relation (always set).
  const targetDomain = domainApp.domain ?? null;
  if (!targetDomain) {
    return Response.json(
      { error: "Domain application has no linked domain — cannot release." },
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

  const released = await prisma.decision.create({
    data: {
      domainApplicationId: decision.domainApplicationId,
      type: decision.type,
      stage: "Released",
      madeById: auth.user.sub,
      notes: decision.notes,
      waitlistRank: decision.waitlistRank,
      interviewRoundId: decision.interviewRoundId,
      parentDecisionId: decision.id,
    },
  });

  // ── Acceptance side-effect (per applicant group) ─────────────────────────
  // Students and Interns become lab members (grant P1 eligibility in the
  // target domain, provision the account, file the onboarding todo). Lab
  // members instead get CoreAssignment rows + an admin notice. Idempotent: a
  // re-release is a no-op.
  let acceptAuditMeta: Record<string, unknown> = {};
  let provisionResult: ProvisionResult | null = null;
  if (decision.type === "Accepted") {
    const onAccept = config.onAccept;
    const u = domainApp.application.user;
    const ctx: AcceptContext = {
      userId: domainApp.application.userId,
      actorId: auth.user.sub,
      domainId: targetDomain.id,
      firstName: u?.firstName ?? "",
      candidateEmail: u?.dartmouthEmail ?? (u?.netId ? `${u.netId}@dartmouth.edu` : null),
    };
    const result = await onAccept(ctx);
    acceptAuditMeta = result.auditMeta;
    provisionResult = result.provision;

    // Single placement: an Accept is final, so the applicant's other domains
    // this cycle are moot. Close every still-undecided sibling DA (selected,
    // no Released decision of its own, not already closed) as "Accepted
    // elsewhere" so it stops reading as a stale "Pending". Rejected/Waitlisted
    // siblings keep their recorded outcome; idempotent on re-release.
    await prisma.domainApplication.updateMany({
      where: {
        applicationId: domainApp.applicationId,
        id: { not: domainApp.id },
        selected: true,
        closureReason: null,
        decisions: { none: { stage: "Released" } },
      },
      data: { closureReason: "AcceptedElsewhere", closedAt: new Date() },
    });
  }

  // ── Send the decision email (hiring's shared email for this decision) ───────
  // Sent whenever a template is bound (always for email-channel cycles;
  // optional for in-app cycles).
  let emailSent = false;
  let _releaseEmailId: string | null = null;
  try {
    const user = domainApp.application.user;
    const intendedEmail =
      user?.dartmouthEmail ??
      (user?.netId ? `${user.netId}@dartmouth.edu` : null);
    const domainName = targetDomain.displayName ?? targetDomain.name ?? "";

    // dev/staging: redirect to the test inbox with a banner naming the real
    // candidate; prod: send to the candidate.
    const to = intendedEmail;

    if (binding && to && user) {
      // The Accepted letter renders the login credentials itself. The temporary
      // password is rendered ONLY into this email — never logged (see the audit
      // metadata below, which omits it). Acceptances that didn't mint one (Lab
      // members, re-releases, provisioning still running) get stand-in values
      // from acceptanceEmailVars instead of blanks.
      const { subject, html, text } = renderSlotMail(
        slot,
        binding,
        {
          firstName: user.firstName,
          domain: domainName,
          ...dateVars,
          ...(decision.type === "Accepted"
            ? acceptanceEmailVars(provisionResult, user.daliEmail ?? null)
            : {}),
        },
      );

      const { id, deduped } = await enqueueOutbound({
        channel: "email",
        purpose: "Hiring",
        dedupKey: `hiring.decision.release:${released.id}:${domainApp.application.userId}`,
        target: to,
        recipientUserId: domainApp.application.userId,
        subject,
        bodyHtml: html,
        bodyText: text,
        eventType: "hiring.decision.release",
      });
      _releaseEmailId = id;
      emailSent = !deduped;
    }
  } catch (err) {
    // Log but don't fail the release if email sending fails.
    console.error("Failed to send release email:", err);
  }

  // ── In-app decision notification (in-app–channel cycles: Lab members) ────────
  // Applicants are current members, so the released decision reaches them in
  // the app rather than by email. Best-effort.
  let inAppNotified = false;
  if (config.decisionChannel === "inApp" && config.decisionNotificationEvent) {
    const accepted = decision.type === "Accepted";
    const copyKey = accepted
      ? ("hiring.core_decision.accepted" as const)
      : decision.type === "Waitlisted"
        ? ("hiring.core_decision.waitlisted" as const)
        : ("hiring.core_decision.other" as const);
    try {
      await notify({
        eventType: config.decisionNotificationEvent,
        createdByUserId: auth.user.sub,
        message: { copyKey, link: config.portalPath },
        recipients: [{ userId: domainApp.application.userId }],
      });
      inAppNotified = true;
    } catch (err) {
      console.error("[decision-release] in-app notify failed:", err);
    }
  }

  // Strip the one-time temp password before it reaches the audit log — it's a
  // live credential and must never be persisted in logs (see CLAUDE.md).
  const provisioningForAudit = provisionResult
    ? (() => {
        const { daliTempPassword: _omit, ...rest } = provisionResult;
        return rest;
      })()
    : null;

  await logAuditEvent({
    action: "decision.release",
    userId: auth.user.sub,
    targetId: released.id,
    metadata: {
      decisionId: released.id,
      parentDecisionId: decision.id,
      domainApplicationId: decision.domainApplicationId,
      type: released.type,
      emailSent,
      inAppNotified,
      provisioning: provisioningForAudit,
      ...acceptAuditMeta,
    },
    request,
  });

  await drainNow([_releaseEmailId]);

  return Response.json(released, { status: 201 });
}
