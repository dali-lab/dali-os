import { STALE_FORM_ERROR } from "~/forms/lib/form-errors";
import { prisma } from "~/lib/db.server";
import { createFormSubmission } from "~/forms/lib/form-submission.server";
import type { Prisma, EduApplicationStatus } from "~/generated/prisma/client";
import { validateAnswers } from "~/forms/lib/public-form";
import { notifyFormSubmission } from "~/forms/lib/submission-notify.server";
import { loadOfferingApplicationForm } from "./application-form.server";
import { registrationOpen } from "./offerings.server";
import { notifyApplicationStatus } from "./notifications.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export type SubmitApplicationResult =
  | { ok: true; status: EduApplicationStatus }
  | { error: string; status: number };

/** Row-lock the offering so concurrent submits can't both take the last seat. */
export async function lockOffering(
  tx: Prisma.TransactionClient,
  offeringId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "EducationOffering" WHERE id = ${offeringId} FOR UPDATE`;
}

export async function approvedCount(
  tx: Prisma.TransactionClient,
  offeringId: string,
): Promise<number> {
  return tx.educationApplication.count({
    where: { offeringId, status: "Approved" },
  });
}

export async function nextWaitlistRank(
  tx: Prisma.TransactionClient,
  offeringId: string,
): Promise<number> {
  const last = await tx.educationApplication.findFirst({
    where: { offeringId, status: "Waitlisted" },
    orderBy: { waitlistRank: "desc" },
    select: { waitlistRank: true },
  });
  return (last?.waitlistRank ?? 0) + 1;
}

/**
 * Submit (or resubmit) an application to an offering. One shared flow:
 * review-required offerings land as Submitted; RSVP-style offerings are
 * auto-approved under capacity and waitlisted past it, decided inside a
 * transaction that row-locks the offering. Resubmission is allowed while a
 * review-required application is still Submitted and the window is open;
 * a Withdrawn applicant may re-apply and goes through the decision branch
 * fresh. Approved/Waitlisted/Rejected applications are final here — status
 * changes go through the decision flow.
 */
export async function submitApplication(args: {
  offeringId: string;
  userId: string;
  answers: Record<string, unknown>;
  // Fingerprint (OfferingApplicationForm.versionUpdatedAt) captured when the
  // applicant loaded the form. Optional (MCP/programmatic callers omit it);
  // when present, a mismatch means the version was edited underneath them.
  versionUpdatedAt?: string;
  request?: Request;
}, tx?: EventTx): Promise<SubmitApplicationResult> {
  const offering = await prisma.educationOffering.findUnique({
    where: { id: args.offeringId },
    select: {
      id: true,
      status: true,
      requiresReview: true,
      capacity: true,
      registrationOpensAt: true,
      registrationClosesAt: true,
    },
  });
  if (!offering) return { error: "Offering not found.", status: 404 };
  if (!registrationOpen(offering))
    return { error: "Registration isn't open for this offering.", status: 400 };

  const form = await loadOfferingApplicationForm(args.offeringId, args.userId);
  if (!form)
    return { error: "This offering isn't accepting applications yet.", status: 400 };

  // The application form's version can be edited in place until first use — if
  // it changed since the applicant loaded it, reject rather than record answers
  // keyed to questions that may no longer exist.
  if (args.versionUpdatedAt && args.versionUpdatedAt !== form.versionUpdatedAt) {
    return {
      error: STALE_FORM_ERROR,
      status: 409,
    };
  }

  const invalid = await validateAnswers(form.questions, args.answers, args.userId);
  if (invalid) return invalid;

  const existing = await prisma.educationApplication.findUnique({
    where: {
      applicantUserId_offeringId: {
        applicantUserId: args.userId,
        offeringId: args.offeringId,
      },
    },
    select: { id: true, status: true, formSubmissionId: true },
  });
  if (
    existing &&
    (existing.status === "Approved" ||
      existing.status === "Waitlisted" ||
      existing.status === "Rejected")
  ) {
    return { error: "You've already applied to this offering.", status: 409 };
  }

  const outcome = await withEventsTx(tx, async (db) => {
    await lockOffering(db, args.offeringId);

    // Review-required → Submitted. RSVP → seat if available, else waitlist.
    let status: EduApplicationStatus;
    let waitlistRank: number | null = null;
    if (offering.requiresReview) {
      status = "Submitted";
    } else if ((await approvedCount(db, args.offeringId)) < offering.capacity) {
      status = "Approved";
    } else {
      status = "Waitlisted";
      waitlistRank = await nextWaitlistRank(db, args.offeringId);
    }

    if (existing) {
      // Resubmit (Submitted) or re-apply (Withdrawn): refresh the answers on
      // the existing FormSubmission when there is one, else create it.
      let formSubmissionId = existing.formSubmissionId;
      if (formSubmissionId) {
        await db.formSubmission.update({
          where: { id: formSubmissionId },
          data: {
            formVersionId: form.versionId,
            answers: args.answers as object,
          },
        });
      } else {
        const submission = await createFormSubmission(db, {
          data: {
            formId: form.formId,
            formVersionId: form.versionId,
            userId: args.userId,
            answers: args.answers as object,
            educationOfferingId: args.offeringId,
            slot: "application",
          },
          select: { id: true },
        }, args.request);
        formSubmissionId = submission.id;
      }
      // A still-Submitted application keeps its status; a Withdrawn one
      // re-enters through the decision branch computed above.
      const nextStatus = existing.status === "Submitted" ? "Submitted" : status;
      await db.educationApplication.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          waitlistRank: nextStatus === "Waitlisted" ? waitlistRank : null,
          formSubmissionId,
          submittedAt: new Date(),
        },
      });
      await emit(db, {
        type: "education.application.submitted",
        entityId: existing.id,
        actor: memberActor(args.userId),
        data: { offeringId: args.offeringId, status: nextStatus },
        request: args.request,
      });
      return { status: nextStatus, applicationId: existing.id };
    }

    const submission = await createFormSubmission(db, {
      data: {
        formId: form.formId,
        formVersionId: form.versionId,
        userId: args.userId,
        answers: args.answers as object,
        educationOfferingId: args.offeringId,
        slot: "application",
      },
      select: { id: true },
    }, args.request);
    const created = await db.educationApplication.create({
      data: {
        applicantUserId: args.userId,
        offeringId: args.offeringId,
        status,
        waitlistRank,
        formSubmissionId: submission.id,
      },
      select: { id: true },
    });
    await emit(db, {
      type: "education.application.submitted",
      entityId: created.id,
      actor: memberActor(args.userId),
      data: { offeringId: args.offeringId, status },
      request: args.request,
    });
    return { status, applicationId: created.id };
  });

  await notifyFormSubmission({
    formId: form.formId,
    submitterUserId: args.userId,
  });
  // RSVP-style submits decide immediately — tell the applicant which way it
  // went. Review-required submits stay silent until an instructor decides.
  if (outcome.status === "Approved" || outcome.status === "Waitlisted") {
    await notifyApplicationStatus(outcome.applicationId);
  }
  return { ok: true, status: outcome.status };
}

export async function getMyApplication(userId: string, offeringId: string) {
  return prisma.educationApplication.findUnique({
    where: {
      applicantUserId_offeringId: { applicantUserId: userId, offeringId },
    },
    select: {
      id: true,
      status: true,
      submittedAt: true,
      waitlistRank: true,
      formSubmission: { select: { answers: true } },
    },
  });
}

/** Applications for the manage review tab, answers paired with their version's questions. */
export async function listApplications(offeringId: string) {
  return prisma.educationApplication.findMany({
    where: { offeringId },
    // Waitlisted rows order by FIFO rank so the review list matches the waitlist
    // panel; every other status has a null rank and falls through to submittedAt.
    orderBy: [{ status: "asc" }, { waitlistRank: "asc" }, { submittedAt: "asc" }],
    select: {
      id: true,
      status: true,
      submittedAt: true,
      waitlistRank: true,
      applicant: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          daliEmail: true,
          dartmouthEmail: true,
          netId: true,
        },
      },
      formSubmission: {
        select: {
          answers: true,
          formVersion: { select: { questions: true } },
        },
      },
    },
  });
}
