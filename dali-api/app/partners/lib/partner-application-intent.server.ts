import { prisma } from "~/lib/db.server";
import { withEvents } from "~/lib/events/emit.server";
import { BadRequestError, NotFoundError } from "~/lib/http-error";
import { isCore } from "~/lib/roles";
import { getFrontendUrl } from "~/lib/app-env";
import { PROJECT_FUNDING_TYPES } from "~/lib/chart-string";
import { APPLICATION_TZ, APPLICATION_TZ_LABEL, formatInTimeZone, zonedDateTimeLocalToUtc } from "~/lib/timezone";
import { updateProjectSettings } from "~/projects/lib/project-settings.server";
import type { PartnerMeetingOutcome } from "~/generated/prisma/enums";
import { EVAL_CRITERIA, EVAL_CRITERIA_VERSION } from "./discovery-rubric";
import { isPartnerRejectReason, isPartnerStage } from "./partner-application";
import { logPartnerActivity, setApplicationStage } from "./partner-activity.server";
import { deletePartnerApplication } from "./partner-application-delete.server";
import { updatePartnerApplication } from "./partner-application-update.server";
import { handleContractIntent, withdrawPartnerContract } from "./partner-contract.server";
import {
  sendDecisionAcceptedEmail,
  sendDecisionRejectedEmail,
  sendLearnMoreRequestEmail,
  sendMeetingInviteEmail,
  sendTriageNextStepsEmail,
} from "./partner-emails.server";
import { handleSowIntent } from "./partner-finance.server";
import { debriefPartnerMeeting, logPartnerMeeting } from "./partner-meetings.server";
import { promotePartnerApplication } from "./partner-promote.server";

export type PartnerApplicationIntentResult = { error: string } | { ok: true; redirectTo?: string };

/** Runs one Core action on a partner application. Callers check that the viewer is Core. */
export async function runPartnerApplicationIntent(
  form: FormData,
  { applicationId, actorUserId, request }: { applicationId: string; actorUserId: string; request: Request },
): Promise<PartnerApplicationIntentResult> {
  const intent = (form.get("intent") as string | null) ?? "details";
  const actor = { actorUserId, request };

  if (intent === "delete") {
    const result = await deletePartnerApplication(applicationId, actorUserId, request);
    if (!result.ok) return { error: result.message };
    return { ok: true, redirectTo: "/core/partners" };
  }

  if (intent === "title") {
    const title = (form.get("title") as string | null)?.trim() ?? "";
    if (!title) return { error: "Title is required." };
    await updatePartnerApplication(applicationId, { title }, actor);
  } else if (intent === "icon") {
    const iconEmoji = (form.get("iconEmoji") as string | null)?.trim() || null;
    const app = await prisma.partnerApplication.findUnique({
      where: { id: applicationId },
      select: { resultingProjectId: true },
    });
    if (!app) return { error: "That application no longer exists." };
    if (app.resultingProjectId) {
      await updateProjectSettings({
        projectId: app.resultingProjectId,
        actorId: actorUserId,
        isCore: true,
        request,
        patch: { iconEmoji: iconEmoji ?? "" },
      });
    } else {
      await updatePartnerApplication(applicationId, { iconEmoji }, actor);
    }
  } else if (intent === "pi") {
    const piUserId = (form.get("piUserId") as string | null) || null;
    if (piUserId && !(await isCore(piUserId))) return { error: "A PI must be a Core member." };
    await updatePartnerApplication(applicationId, { piUserId }, actor);
  } else if (intent === "stage") {
    const stage = form.get("stage");
    if (!isPartnerStage(stage)) {
      return { error: "Invalid stage." };
    }
    await setApplicationStage(prisma, {
      applicationId,
      to: stage,
      actorUserId,
      request,
    });
  } else if (intent === "details") {
    const summaryRaw = (form.get("summary") as string | null)?.trim() ?? "";
    // The form posts one targetTermId per selected term; blank/duplicate
    // entries are dropped so an empty list cleanly clears all target terms.
    const termIds = [
      ...new Set(
        form
          .getAll("targetTermId")
          .map((v) => String(v).trim())
          .filter(Boolean),
      ),
    ];
    if (termIds.length > 0) {
      const found = await prisma.term.findMany({
        where: { id: { in: termIds } },
        select: { id: true },
      });
      if (found.length !== termIds.length) {
        return { error: "One of those terms no longer exists." };
      }
    }
    // Keep retained join rows: they now own term-specific planning metadata.
    await withEvents(async (tx) => {
      await updatePartnerApplication(applicationId, { summary: summaryRaw === "" ? null : summaryRaw }, actor, tx);
      await tx.partnerApplicationTargetTerm.deleteMany({
        where: { applicationId, termId: { notIn: termIds } },
      });
      await tx.partnerApplicationTargetTerm.createMany({
        data: termIds.map((termId) => ({
          applicationId,
          termId,
        })),
        skipDuplicates: true,
      });
    });
  } else if (intent === "promote") {
    const orgName = form.get("orgName");
    try {
      const result = await promotePartnerApplication({
        applicationId,
        orgName: typeof orgName === "string" ? orgName : undefined,
        actorUserId,
        request,
      });
      return { ok: true, redirectTo: `/projects/${result.projectId}` };
    } catch (err) {
      if (err instanceof NotFoundError) return { error: "That application no longer exists." };
      if (err instanceof BadRequestError) {
        return { error: "Pick at least one target term before reopening the project." };
      }
      throw err;
    }

  // ─── CRM intents ────────────────────────────────────────────────────────

  } else if (
    intent === "offer-meeting" ||
    intent === "send-application" ||
    intent === "reject" ||
    intent === "learn-more" ||
    intent === "accept" ||
    intent === "eval" ||
    intent === "acceptance" ||
    intent === "meeting-create" ||
    intent === "meeting-debrief" ||
    intent === "note" ||
    intent === "next-step" ||
    intent === "hold" ||
    intent === "deal-terms" ||
    intent === "summary" ||
    intent === "contract-send" ||
    intent === "contract-withdraw" ||
    intent === "sow-state"
  ) {
    if (intent === "offer-meeting") {
      const when = (form.get("when") as string | null)?.trim() ?? "";
      const details = (form.get("details") as string | null)?.trim() || undefined;
      if (!when) return { error: "Meeting time is required." };
      const applicant = await prisma.partnerApplication.findUnique({
        where: { id: applicationId },
        select: { applicantContact: { select: { name: true, email: true } } },
      });
      await setApplicationStage(prisma, {
        applicationId,
        to: "Interview",
        actorUserId,
        request,
      });
      if (applicant?.applicantContact?.email) {
        await sendMeetingInviteEmail(
          applicant.applicantContact.email,
          applicant.applicantContact.name,
          when,
          details,
          { applicationId, actorUserId },
        );
      }

    } else if (intent === "send-application") {
      const nextSteps =
        (form.get("nextSteps") as string | null)?.trim() ||
        `We'd love to learn more about your project. Please fill out our application at ${getFrontendUrl()}/partner/apply`;
      const applicant = await prisma.partnerApplication.findUnique({
        where: { id: applicationId },
        select: { applicantContact: { select: { name: true, email: true } } },
      });
      // No stage change — this just nudges the partner toward the application
      // form. A card can sit in New and get this email more than once.
      if (applicant?.applicantContact?.email) {
        await sendTriageNextStepsEmail(
          applicant.applicantContact.email,
          applicant.applicantContact.name,
          nextSteps + `\n\nApply here: ${getFrontendUrl()}/partner/apply`,
          { applicationId, actorUserId },
        );
      }

    } else if (intent === "reject") {
      const rejectReason = form.get("rejectReason");
      if (!isPartnerRejectReason(rejectReason)) {
        return { error: "Choose a rejection reason." };
      }
      const reason = (form.get("reason") as string | null)?.trim() || undefined;
      const applicant = await prisma.partnerApplication.findUnique({
        where: { id: applicationId },
        select: { applicantContact: { select: { name: true, email: true } } },
      });
      await setApplicationStage(prisma, {
        applicationId,
        to: "Rejected",
        actorUserId,
        request,
        data: { decisionReason: reason ?? null, rejectReason },
        meta: { rejectReason, ...(reason ? { reason } : {}) },
      });
      if (applicant?.applicantContact?.email) {
        await sendDecisionRejectedEmail(
          applicant.applicantContact.email,
          applicant.applicantContact.name,
          reason,
          { applicationId, actorUserId },
        );
      }

    } else if (intent === "learn-more") {
      const whatWeNeed = (form.get("whatWeNeed") as string | null)?.trim() ?? "";
      if (!whatWeNeed) return { error: "Please describe what you need from the partner." };
      const applicant = await prisma.partnerApplication.findUnique({
        where: { id: applicationId },
        select: { applicantContact: { select: { name: true, email: true } } },
      });
      // No stage change — "learn more" is a side-request, not a funnel move.
      await updatePartnerApplication(applicationId, { decisionReason: whatWeNeed }, actor);
      if (applicant?.applicantContact?.email) {
        await sendLearnMoreRequestEmail(
          applicant.applicantContact.email,
          applicant.applicantContact.name,
          whatWeNeed,
          { applicationId, actorUserId },
        );
      }

    } else if (intent === "accept") {
      const app = await prisma.partnerApplication.findUnique({
        where: { id: applicationId },
        select: {
          title: true,
          applicantContact: { select: { name: true, email: true } },
        },
      });
      await setApplicationStage(prisma, {
        applicationId,
        to: "Accepted",
        actorUserId,
        request,
      });
      if (app?.applicantContact?.email) {
        await sendDecisionAcceptedEmail(
          app.applicantContact.email,
          app.applicantContact.name,
          app.title,
          { applicationId, actorUserId },
        );
      }

    } else if (intent === "eval") {
      const rubric: Record<string, unknown> = {};
      for (const c of EVAL_CRITERIA) {
        const raw = form.get(`score_${c.key}`);
        if (raw !== null && raw !== "") {
          const n = Number(raw);
          if (Number.isInteger(n) && n >= 1 && n <= 5) rubric[c.key] = n;
        }
      }
      const notes = (form.get("evalNotes") as string | null)?.trim() || undefined;
      if (notes) rubric.notes = notes;
      rubric.criteriaVersion = EVAL_CRITERIA_VERSION;

      const interviewRatingRaw = form.get("interviewRating");
      const interviewRating =
        interviewRatingRaw !== null && interviewRatingRaw !== ""
          ? Math.min(5, Math.max(1, Math.round(Number(interviewRatingRaw))))
          : null;

      await updatePartnerApplication(
        applicationId,
        {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          evalRubric: rubric as any,
          ...(interviewRating !== null ? { interviewRating } : {}),
        },
        actor,
      );
      await logPartnerActivity(prisma, {
        applicationId,
        actorUserId,
        type: "Evaluated",
        ...(interviewRating !== null
          ? { metadata: { interviewRating } }
          : {}),
      });

    } else if (intent === "acceptance") {
      const ambiguityRaw = form.get("ambiguityRating");
      const ambiguityRating =
        ambiguityRaw !== null && ambiguityRaw !== ""
          ? Math.min(5, Math.max(1, Math.round(Number(ambiguityRaw))))
          : null;
      const fundingTypeRaw = form.get("fundingType");
      const fundingType =
        typeof fundingTypeRaw === "string" &&
        (PROJECT_FUNDING_TYPES as readonly string[]).includes(fundingTypeRaw)
          ? (fundingTypeRaw as (typeof PROJECT_FUNDING_TYPES)[number])
          : null;
      await updatePartnerApplication(
        applicationId,
        {
          ...(ambiguityRating !== null ? { ambiguityRating } : {}),
          fundingType,
        },
        actor,
      );

    } else if (intent === "meeting-create") {
      const dateRaw = (form.get("meetingDate") as string | null)?.trim() ?? "";
      if (!dateRaw) return { error: "Meeting date is required." };
      const scheduledAt = zonedDateTimeLocalToUtc(dateRaw, APPLICATION_TZ);
      if (!scheduledAt || isNaN(scheduledAt.getTime())) return { error: "Invalid meeting date." };
      const attendeeUserIds = form
        .getAll("attendeeUserIds")
        .map((v) => String(v).trim())
        .filter(Boolean);
      const notes = (form.get("meetingNotes") as string | null)?.trim() || undefined;

      const app = await prisma.partnerApplication.findUnique({
        where: { id: applicationId },
        select: { applicantContact: { select: { name: true, email: true } } },
      });
      try {
        await logPartnerMeeting({
          applicationId,
          scheduledAt,
          attendeeUserIds,
          notes: notes ?? null,
          actorUserId,
        });
      } catch (err) {
        if (err instanceof NotFoundError) return { error: "That application no longer exists." };
        throw err;
      }

      const notifyPartner = form.get("notifyPartner") === "on";
      if (notifyPartner && app?.applicantContact?.email) {
        const when = `${formatInTimeZone(scheduledAt, APPLICATION_TZ, {
          dateStyle: "long",
          timeStyle: "short",
        })} ${APPLICATION_TZ_LABEL}`;
        await sendMeetingInviteEmail(
          app.applicantContact.email,
          app.applicantContact.name,
          when,
          notes,
          { applicationId, actorUserId },
        );
      }

    } else if (intent === "meeting-debrief") {
      const meetingId = (form.get("meetingId") as string | null)?.trim() ?? "";
      if (!meetingId) return { error: "Meeting ID is required." };
      const debrief = (form.get("debrief") as string | null)?.trim() || null;
      const outcomeRaw = (form.get("outcome") as string | null)?.trim() ?? "";
      const validOutcomes: PartnerMeetingOutcome[] = ["Advance", "Hold", "Reject", "MoreInfoNeeded"];
      const outcome = validOutcomes.includes(outcomeRaw as PartnerMeetingOutcome)
        ? (outcomeRaw as PartnerMeetingOutcome)
        : null;
      try {
        await debriefPartnerMeeting({
          applicationId,
          meetingId,
          debrief,
          outcome,
          actorUserId,
        });
      } catch (err) {
        if (err instanceof NotFoundError) return { error: "That meeting no longer exists." };
        throw err;
      }

    } else if (intent === "note") {
      const body = (form.get("body") as string | null)?.trim() ?? "";
      if (!body) return { error: "Note can't be empty." };
      await logPartnerActivity(prisma, {
        applicationId,
        actorUserId,
        type: "Note",
        body,
      });

    } else if (intent === "next-step") {
      const nextStep = (form.get("nextStep") as string | null)?.trim() ?? "";
      const nextStepDueAtRaw = (form.get("nextStepDueAt") as string | null)?.trim() ?? "";
      const nextStepDueAt = nextStepDueAtRaw ? new Date(nextStepDueAtRaw) : null;
      if (nextStepDueAt && isNaN(nextStepDueAt.getTime())) {
        return { error: "Invalid due date." };
      }
      await updatePartnerApplication(
        applicationId,
        { nextStep: nextStep === "" ? null : nextStep, nextStepDueAt },
        actor,
      );

    } else if (intent === "hold") {
      const holdUntilRaw = (form.get("holdUntil") as string | null)?.trim() ?? "";
      const holdUntil = holdUntilRaw ? new Date(holdUntilRaw) : null;
      if (holdUntil && isNaN(holdUntil.getTime())) {
        return { error: "Invalid paused-until date." };
      }
      await updatePartnerApplication(applicationId, { holdUntil }, actor);

    } else if (intent === "deal-terms") {
      const fundingTypeRaw = form.get("fundingType");
      const fundingType =
        typeof fundingTypeRaw === "string" &&
        (PROJECT_FUNDING_TYPES as readonly string[]).includes(fundingTypeRaw)
          ? (fundingTypeRaw as (typeof PROJECT_FUNDING_TYPES)[number])
          : null;
      const feeCentsRaw = (form.get("feeCents") as string | null)?.trim() ?? "";
      const feeCents = feeCentsRaw ? Math.max(0, Math.round(Number(feeCentsRaw))) : null;
      if (feeCentsRaw && (feeCents === null || isNaN(feeCents))) {
        return { error: "Invalid fee." };
      }
      const legalEntityName = (form.get("legalEntityName") as string | null)?.trim() || null;
      const legalEntityAddress = (form.get("legalEntityAddress") as string | null)?.trim() || null;
      const paymentSchedule = (form.get("paymentSchedule") as string | null)?.trim() || null;
      await updatePartnerApplication(
        applicationId,
        { fundingType, feeCents, legalEntityName, legalEntityAddress, paymentSchedule },
        actor,
      );

    } else if (intent === "summary") {
      const summaryRaw = (form.get("summary") as string | null)?.trim() ?? "";
      await updatePartnerApplication(applicationId, { summary: summaryRaw === "" ? null : summaryRaw }, actor);

    } else if (intent === "contract-send") {
      const result = await handleContractIntent(form, {
        applicationId,
        actorUserId,
        request,
      });
      if ("error" in result) return { error: result.error };

    } else if (intent === "contract-withdraw") {
      const result = await withdrawPartnerContract({
        applicationId,
        actorUserId,
        request,
      });
      if ("error" in result) return { error: result.error };

    } else if (intent === "sow-state") {
      const result = await handleSowIntent(form, {
        applicationId,
        actorUserId,
        request,
      });
      if ("error" in result) return { error: result.error };
    }

  } else {
    return { error: "Unknown action." };
  }
  return { ok: true };
}
