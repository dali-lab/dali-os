import type { Decision, DecisionType } from "~/generated/prisma/client";
import { logAuditEvent } from "~/lib/audit";
import { emit, emitMany, MAX_EMIT_MANY, memberActor, withEvents, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { drainNow, enqueueOutbound } from "~/lib/outbound.server";
import { notify } from "~/lib/notify.server";
import { renderSlotMail } from "~/hiring/lib/slot-mail.server";
import { acceptanceEmailVars } from "~/members/lib/welcome.server";
import type { ProvisionResult } from "~/members/lib/provisioning.server";
import type { AcceptContext, applicantGroup } from "~/hiring/lib/applicant-groups.server";
import type { TemplateSlot } from "~/hiring/lib/email-variables";
import type { getHiringEmail } from "~/hiring/lib/hiring-emails.server";
import { isReopenedDraft, isWithdrawn, type StatusUpdateLike } from "~/hiring/lib/application-pipeline-filter";
import { decisionStanding } from "~/hiring/lib/decision-pills";

export async function createDecision(
  args: {
    cycleId: string;
    domainApplicationId: string;
    actorId: string;
    type: DecisionType;
    stage: "Draft" | "Final" | "Released";
    notes: string | null;
    waitlistRank: number | null;
    interviewRoundId: string | null;
    request?: Request;
  },
  tx?: EventTx,
): Promise<Decision> {
  return withEventsTx(tx, async (db) => {
    const decision = await db.decision.create({
      data: {
        domainApplicationId: args.domainApplicationId,
        type: args.type,
        stage: args.stage,
        madeById: args.actorId,
        notes: args.notes,
        waitlistRank: args.waitlistRank,
        interviewRoundId: args.interviewRoundId,
      },
    });
    await emit(db, {
      type: "hiring.decision.created",
      entityId: decision.id,
      actor: memberActor(args.actorId),
      data: {
        cycleId: args.cycleId,
        domainApplicationId: args.domainApplicationId,
        decisionType: args.type,
        stage: args.stage,
        waitlistRank: args.waitlistRank ?? undefined,
      },
      request: args.request,
    });
    return decision;
  });
}

export async function createDraftDecisions(
  tx: EventTx,
  args: {
    cycleId: string;
    actorId: string;
    request?: Request;
    rows: Array<{
      domainApplicationId: string;
      type: DecisionType;
      waitlistRank: number | null;
      interviewRoundId: string | null;
    }>;
  },
): Promise<void> {
  const created: Array<{ id: string; row: (typeof args.rows)[number] }> = [];
  for (const row of args.rows) {
    const decision = await tx.decision.create({
      data: {
        domainApplicationId: row.domainApplicationId,
        type: row.type,
        stage: "Draft",
        madeById: args.actorId,
        waitlistRank: row.waitlistRank,
        interviewRoundId: row.interviewRoundId,
      },
    });
    created.push({ id: decision.id, row });
  }
  for (let i = 0; i < created.length; i += MAX_EMIT_MANY) {
    await emitMany(
      tx,
      created.slice(i, i + MAX_EMIT_MANY).map(({ id, row }) => ({
        type: "hiring.decision.created" as const,
        entityId: id,
        actor: memberActor(args.actorId),
        data: {
          cycleId: args.cycleId,
          domainApplicationId: row.domainApplicationId,
          decisionType: row.type,
          stage: "Draft" as const,
          waitlistRank: row.waitlistRank ?? undefined,
        },
        request: args.request,
      })),
    );
  }
}

export class AlreadyFinalizedError extends Error {}
export class AlreadyReleasedError extends Error {}
export class DecisionReplacedError extends Error {}

export function releasedOutcomeReason(outcome: "Accepted" | "Rejected"): string {
  return outcome === "Accepted"
    ? "An acceptance was already released to this applicant, so no other decision can go out."
    : "A rejection was already released to this applicant, so no other decision can go out.";
}

async function assertStillStands(db: EventTx, decision: Decision): Promise<void> {
  const decisions = await db.decision.findMany({ where: { domainApplicationId: decision.domainApplicationId } });
  const standing = decisionStanding(decision, decisions);
  if (standing.state === "outcomeReleased") throw new DecisionReplacedError(releasedOutcomeReason(standing.outcome));
  if (standing.state === "replaced") {
    throw new DecisionReplacedError("A newer decision replaced this one. Reload the page to see it.");
  }
}

export function closedToDecisionsReason(da: {
  closureReason: string | null;
  application: { statusUpdates: StatusUpdateLike[] };
}): string | null {
  if (isWithdrawn(da.application.statusUpdates)) {
    return "The applicant withdrew their application, so there's no decision to make.";
  }
  if (isReopenedDraft(da.application.statusUpdates)) {
    return "The applicant reopened their application and hasn't submitted it again.";
  }
  if (da.closureReason === "WithdrawnByApplicant") {
    return "The applicant withdrew from this domain, so there's no decision to make.";
  }
  if (da.closureReason === "AcceptedElsewhere") {
    return "They were accepted to another domain, so this one is closed.";
  }
  return da.closureReason ? "This application is closed." : null;
}

// Locks sibling domains too, in id order: an acceptance closes them, so two releases for one applicant could deadlock.
async function lockApplicationDomains(db: EventTx, domainApplicationId: string): Promise<void> {
  await db.$queryRaw`
    SELECT "id" FROM "DomainApplication"
    WHERE "applicationId" = (SELECT "applicationId" FROM "DomainApplication" WHERE "id" = ${domainApplicationId})
    ORDER BY "id" FOR UPDATE`;
}

export async function finalizeDecision(
  args: { decision: Decision; cycleId: string; actorId: string; request?: Request },
  tx?: EventTx,
): Promise<Decision> {
  const { decision } = args;
  return withEventsTx(tx, async (db) => {
    await lockApplicationDomains(db, decision.domainApplicationId);
    const existing = await db.decision.findFirst({
      where: {
        domainApplicationId: decision.domainApplicationId,
        type: decision.type,
        interviewRoundId: decision.interviewRoundId,
        stage: { in: ["Final", "Released"] },
      },
      select: { id: true },
    });
    if (existing) throw new AlreadyFinalizedError();
    await assertStillStands(db, decision);
    const finalized = await db.decision.create({
      data: {
        domainApplicationId: decision.domainApplicationId,
        type: decision.type,
        stage: "Final",
        madeById: args.actorId,
        notes: decision.notes,
        waitlistRank: decision.waitlistRank,
        interviewRoundId: decision.interviewRoundId,
        parentDecisionId: decision.id,
      },
    });
    await emit(db, {
      type: "hiring.decision.finalized",
      entityId: finalized.id,
      actor: memberActor(args.actorId),
      data: {
        cycleId: args.cycleId,
        domainApplicationId: decision.domainApplicationId,
        decisionType: decision.type,
        parentDecisionId: decision.id,
      },
      auditMetadata: { decisionId: finalized.id },
      request: args.request,
    });
    return finalized;
  });
}

export function provisioningForAudit(provision: ProvisionResult | null) {
  if (!provision) return null;
  const { daliTempPassword: _omit, ...rest } = provision;
  return rest;
}

export async function runAcceptEffects(args: {
  config: Pick<ReturnType<typeof applicantGroup>, "onAccept">;
  ctx: AcceptContext;
  label: string;
}): Promise<{ auditMeta: Record<string, unknown>; provision: ProvisionResult | null }> {
  try {
    return await args.config.onAccept(args.ctx);
  } catch (err) {
    console.error(`${args.label}: acceptance side effects failed:`, err);
    return { auditMeta: {}, provision: null };
  }
}

type HiringEmailBinding = NonNullable<Awaited<ReturnType<typeof getHiringEmail>>>;

export async function enqueueApplicantMail(args: {
  slot: TemplateSlot;
  binding: HiringEmailBinding;
  user: { firstName: string | null; dartmouthEmail: string | null; daliEmail?: string | null; netId: string | null };
  userId: string;
  domainName: string;
  dateVars: Record<string, string>;
  provision: ProvisionResult | null;
  accepted: boolean;
  dedupKey: string;
  eventType: string;
  label: string;
}): Promise<{ id: string | null; sent: boolean }> {
  try {
    const { user } = args;
    const to = user.dartmouthEmail ?? (user.netId ? `${user.netId}@dartmouth.edu` : null);
    if (!to) return { id: null, sent: false };
    const { subject, html, text } = renderSlotMail(args.slot, args.binding, {
      firstName: user.firstName ?? "",
      domain: args.domainName,
      ...args.dateVars,
      ...(args.accepted ? acceptanceEmailVars(args.provision, user.daliEmail ?? null) : {}),
    });
    const { id, deduped } = await enqueueOutbound({
      channel: "email",
      purpose: "Hiring",
      dedupKey: args.dedupKey,
      target: to,
      recipientUserId: args.userId,
      subject,
      bodyHtml: html,
      bodyText: text,
      eventType: args.eventType,
    });
    return { id, sent: !deduped };
  } catch (err) {
    console.error(`${args.label}: email send failed:`, err);
    return { id: null, sent: false };
  }
}

export async function closeOtherOpenApplications(
  tx: EventTx,
  a: { applicationId: string; domainApplicationId: string },
): Promise<number> {
  const { count } = await tx.domainApplication.updateMany({
    where: {
      applicationId: a.applicationId,
      id: { not: a.domainApplicationId },
      selected: true,
      closureReason: null,
      decisions: { none: { stage: "Released" } },
    },
    data: { closureReason: "AcceptedElsewhere", closedAt: new Date() },
  });
  return count;
}

export async function notifyDecisionInApp(a: {
  config: Pick<ReturnType<typeof applicantGroup>, "decisionChannel" | "decisionNotificationEvent" | "portalPath">;
  decisionType: DecisionType;
  applicantId: string;
  actorId: string;
}): Promise<boolean> {
  const { config } = a;
  if (config.decisionChannel !== "inApp" || !config.decisionNotificationEvent) return false;
  const copyKey =
    a.decisionType === "Accepted"
      ? ("hiring.core_decision.accepted" as const)
      : a.decisionType === "Waitlisted"
        ? ("hiring.core_decision.waitlisted" as const)
        : ("hiring.core_decision.other" as const);
  try {
    await notify({
      eventType: config.decisionNotificationEvent,
      createdByUserId: a.actorId,
      message: { copyKey, link: config.portalPath },
      recipients: [{ userId: a.applicantId }],
    });
    return true;
  } catch (err) {
    console.error("[decision-release] in-app notify failed:", err);
    return false;
  }
}

export type ReleaseInput = {
  decision: Decision;
  domainApp: {
    id: string;
    applicationId: string;
    application: {
      userId: string;
      applicationCycleId: string;
      user: { firstName: string | null; dartmouthEmail: string | null; daliEmail: string | null; netId: string | null };
    };
  };
  targetDomain: { id: string; name: string | null; displayName: string | null };
  config: ReturnType<typeof applicantGroup>;
  slot: TemplateSlot;
  binding: HiringEmailBinding | null;
  dateVars: Record<string, string>;
  actorId: string;
  request: Request;
};

export async function releaseDecision(input: ReleaseInput): Promise<Decision> {
  const { decision, domainApp, targetDomain, config, binding, actorId, request } = input;
  const cycleId = domainApp.application.applicationCycleId;
  const applicantId = domainApp.application.userId;

  const released = await withEvents(async (tx) => {
    await lockApplicationDomains(tx, decision.domainApplicationId);
    const existing = await tx.decision.findFirst({
      where: {
        domainApplicationId: decision.domainApplicationId,
        type: decision.type,
        interviewRoundId: decision.interviewRoundId,
        stage: "Released",
      },
      select: { id: true },
    });
    if (existing) throw new AlreadyReleasedError();
    await assertStillStands(tx, decision);
    const rel = await tx.decision.create({
      data: {
        domainApplicationId: decision.domainApplicationId,
        type: decision.type,
        stage: "Released",
        madeById: actorId,
        notes: decision.notes,
        waitlistRank: decision.waitlistRank,
        interviewRoundId: decision.interviewRoundId,
        parentDecisionId: decision.id,
      },
    });
    if (decision.type === "Accepted") {
      await closeOtherOpenApplications(tx, {
        applicationId: domainApp.applicationId,
        domainApplicationId: domainApp.id,
      });
    }
    await emit(tx, {
      type: "hiring.decision.released",
      entityId: rel.id,
      actor: memberActor(actorId),
      data: {
        cycleId,
        domainApplicationId: decision.domainApplicationId,
        decisionType: decision.type,
        parentDecisionId: decision.id,
      },
      auditMetadata: { decisionId: rel.id },
      request,
    });
    return rel;
  });

  let acceptAuditMeta: Record<string, unknown> = {};
  let provision: ProvisionResult | null = null;
  if (decision.type === "Accepted") {
    const u = domainApp.application.user;
    const result = await runAcceptEffects({
      config,
      ctx: {
        userId: applicantId,
        actorId,
        domainId: targetDomain.id,
        firstName: u?.firstName ?? "",
        candidateEmail: u?.dartmouthEmail ?? (u?.netId ? `${u.netId}@dartmouth.edu` : null),
      },
      label: "decision release",
    });
    acceptAuditMeta = result.auditMeta;
    provision = result.provision;
  }

  let emailSent = false;
  let emailId: string | null = null;
  if (binding) {
    const mail = await enqueueApplicantMail({
      slot: input.slot,
      binding,
      user: domainApp.application.user,
      userId: applicantId,
      domainName: targetDomain.name ?? targetDomain.displayName ?? "",
      dateVars: input.dateVars,
      provision,
      accepted: decision.type === "Accepted",
      dedupKey: `hiring.decision.release:${released.id}:${applicantId}`,
      eventType: "hiring.decision.release",
      label: "decision release",
    });
    emailId = mail.id;
    emailSent = mail.sent;
  }

  const inAppNotified = await notifyDecisionInApp({
    config,
    decisionType: decision.type,
    applicantId,
    actorId,
  });

  await logAuditEvent({
    action: "decision.release.effects",
    userId: actorId,
    targetId: released.id,
    metadata: {
      decisionId: released.id,
      emailSent,
      inAppNotified,
      provisioning: provisioningForAudit(provision),
      ...acceptAuditMeta,
    },
    request,
  });

  await drainNow([emailId]);

  return released;
}
