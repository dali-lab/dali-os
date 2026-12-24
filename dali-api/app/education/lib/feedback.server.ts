import { claimForm, withFormLock } from "~/forms/lib/form-binding.server";
import { prisma } from "~/lib/db.server";
import type { Prisma } from "~/generated/prisma/client";
import { notify } from "~/lib/notify.server";
import { logAuditEvent } from "~/lib/audit";
import { withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { emitOfferingUpdated } from "~/lib/offering-events.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import type { Question } from "~/types";
import { buildAnswerLabelMaps, buildResponseGrid, unionQuestions } from "~/forms/lib/answer-rows.server";
import { summarizeResponses } from "~/forms/lib/version-summary";

// Session feedback + instructor exit surveys, built on the shared Forms
// system via EducationFormBinding (mirrors StaffingCycleFormBinding). Slots:
export const SESSION_FEEDBACK_SLOT = "session-feedback";
export const INSTRUCTOR_EXIT_SLOT = "instructor-exit";

export type EducationFillContext = {
  slot: string;
  offeringId: string;
  sessionId: string | null;
};

/**
 * Validate an education fill: the form must be bound to the offering the
 * context names, and the submitter must be authorized for the slot
 * (session-feedback → Approved enrollee; instructor-exit → offering
 * instructor). Never trusts the client beyond the ids — everything is
 * re-derived here. Returns null when the context doesn't check out.
 */
export async function educationFillContext(args: {
  formId: string;
  userId: string;
  sessionId?: string | null;
  offeringId?: string | null;
}): Promise<EducationFillContext | null> {
  if (args.sessionId) {
    const session = await prisma.educationSession.findUnique({
      where: { id: args.sessionId },
      select: { id: true, offeringId: true },
    });
    if (!session) return null;
    const binding = await prisma.educationFormBinding.findUnique({
      where: {
        offeringId_slot: { offeringId: session.offeringId, slot: SESSION_FEEDBACK_SLOT },
      },
      select: { formId: true },
    });
    if (!binding || binding.formId !== args.formId) return null;
    const application = await prisma.educationApplication.findUnique({
      where: {
        applicantUserId_offeringId: {
          applicantUserId: args.userId,
          offeringId: session.offeringId,
        },
      },
      select: { status: true },
    });
    if (application?.status !== "Approved") return null;
    return {
      slot: SESSION_FEEDBACK_SLOT,
      offeringId: session.offeringId,
      sessionId: session.id,
    };
  }

  if (args.offeringId) {
    const binding = await prisma.educationFormBinding.findUnique({
      where: {
        offeringId_slot: { offeringId: args.offeringId, slot: INSTRUCTOR_EXIT_SLOT },
      },
      select: { formId: true },
    });
    if (!binding || binding.formId !== args.formId) return null;
    const instructor = await prisma.instructorAssignment.findFirst({
      where: { userId: args.userId, offeringId: args.offeringId },
      select: { id: true },
    });
    if (!instructor) return null;
    return { slot: INSTRUCTOR_EXIT_SLOT, offeringId: args.offeringId, sessionId: null };
  }

  return null;
}

export async function existingEducationSubmission(args: {
  formId: string;
  userId: string;
  context: EducationFillContext;
}): Promise<{ id: string; createdAt: Date } | null> {
  return prisma.formSubmission.findFirst({
    where: {
      formId: args.formId,
      userId: args.userId,
      slot: args.context.slot,
      educationOfferingId: args.context.offeringId,
      educationSessionId: args.context.sessionId,
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, createdAt: true },
  });
}

export async function educationFillBlock(args: {
  formId: string;
  userId: string;
  sessionId?: string | null;
  offeringId?: string | null;
}): Promise<{ at: Date } | null> {
  const context = await educationFillContext(args);
  if (!context) return null;
  const existing = await existingEducationSubmission({ formId: args.formId, userId: args.userId, context });
  return existing ? { at: existing.createdAt } : null;
}

/**
 * Loader-side gate for non-members opening /forms/fill/:token with education
 * context. True when the context would validate for this user.
 */
export async function canFillEducationForm(args: {
  token: string;
  userId: string;
  sessionId?: string | null;
  offeringId?: string | null;
}): Promise<boolean> {
  const form = await prisma.form.findUnique({
    where: { publicToken: args.token },
    select: { id: true },
  });
  if (!form) return false;
  const context = await educationFillContext({
    formId: form.id,
    userId: args.userId,
    sessionId: args.sessionId,
    offeringId: args.offeringId,
  });
  return context !== null;
}

/**
 * Close only the todo that pointed at THIS session/offering fill. A single
 * feedback form is bound across N sessions, so the generic formId-wide
 * closeFormTodos would wipe every pending session todo on one submit.
 */
export async function closeEducationFormTodos(
  tx: Pick<Prisma.TransactionClient, "notification">,
  args: { userId: string; formId: string; linkQuery: string },
): Promise<void> {
  await tx.notification.updateMany({
    where: {
      recipientUserId: args.userId,
      isTodo: true,
      readAt: null,
      formId: args.formId,
      link: { contains: args.linkQuery },
    },
    data: { readAt: new Date() },
  });
}

async function boundPublishedForm(offeringId: string, slot: string) {
  const binding = await prisma.educationFormBinding.findUnique({
    where: { offeringId_slot: { offeringId, slot } },
    select: {
      form: { select: { id: true, name: true, published: true, publicToken: true } },
    },
  });
  const form = binding?.form;
  if (!form?.published || !form.publicToken) return null;
  return form;
}

export type SessionFeedbackOutcome =
  | { status: "no-form" }
  | { status: "missing" }
  | { status: "done"; asked: number; skipped: number; failures: { userId: string; error: unknown }[] };

/**
 * Ask everyone marked Present at a session for feedback. Called after each
 * attendance save; deduped per (user, form, session link) so later-marked
 * attendees still get asked without double-notifying earlier ones.
 */
export async function requestSessionFeedback(args: {
  offeringId: string;
  sessionId: string;
  presentUserIds: string[];
}): Promise<SessionFeedbackOutcome> {
  if (args.presentUserIds.length === 0) return { status: "done", asked: 0, skipped: 0, failures: [] };
  const form = await boundPublishedForm(args.offeringId, SESSION_FEEDBACK_SLOT);
  if (!form) return { status: "no-form" };

  const [offering, session, users] = await Promise.all([
    prisma.educationOffering.findUnique({
      where: { id: args.offeringId },
      select: { title: true },
    }),
    prisma.educationSession.findUnique({
      where: { id: args.sessionId },
      select: { sequence: true, feedbackRequestedAt: true },
    }),
    prisma.user.findMany({
      where: { id: { in: args.presentUserIds } },
      select: { id: true },
    }),
  ]);
  if (!offering || !session) return { status: "missing" };

  const linkQuery = `?session=${args.sessionId}`;
  const link = `/forms/fill/${form.publicToken}${linkQuery}`;

  let asked = 0;
  let skipped = 0;
  const failures: { userId: string; error: unknown }[] = [];
  for (const user of users) {
    try {
      const [existingTodo, existingSubmission] = await Promise.all([
        prisma.notification.findFirst({
          where: {
            recipientUserId: user.id,
            formId: form.id,
            link: { contains: linkQuery },
          },
          select: { id: true },
        }),
        prisma.formSubmission.findFirst({
          where: {
            formId: form.id,
            userId: user.id,
            educationSessionId: args.sessionId,
          },
          select: { id: true },
        }),
      ]);
      if (existingTodo || existingSubmission) {
        skipped += 1;
        continue;
      }

      await notify({
        eventType: "education.feedback_request",
        message: {
          isTodo: true,
          formId: form.id,
          copyKey: "education.feedback_request.session",
          vars: { contextName: offering.title, count: String(session.sequence) },
          link,
          linkLabel: "Share your feedback",
        },
        recipients: [{ userId: user.id }],
      });
      asked += 1;
    } catch (err) {
      console.error("session feedback request failed", {
        userId: user.id,
        sessionId: args.sessionId,
        error: err instanceof Error ? err.message : String(err),
      });
      failures.push({ userId: user.id, error: err });
    }
  }

  // Left unstamped after a failure so the sweep retries; the per-user dedupe skips anyone already asked.
  if (!session.feedbackRequestedAt && failures.length === 0) {
    await prisma.educationSession.update({
      where: { id: args.sessionId },
      data: { feedbackRequestedAt: new Date() },
    });
  }
  return { status: "done", asked, skipped, failures };
}

/** Exit-survey todos for every instructor, fired from course close-out. */
export async function requestInstructorExitSurveys(offeringId: string): Promise<void> {
  const form = await boundPublishedForm(offeringId, INSTRUCTOR_EXIT_SLOT);
  if (!form) return;
  const offering = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    select: { title: true, instructors: { select: { userId: true } } },
  });
  if (!offering) return;

  const linkQuery = `?offering=${offeringId}`;
  for (const instructor of offering.instructors) {
    try {
      const existing = await prisma.notification.findFirst({
        where: {
          recipientUserId: instructor.userId,
          formId: form.id,
          link: { contains: linkQuery },
        },
        select: { id: true },
      });
      if (existing) continue;
      await notify({
        eventType: "education.feedback_request",
        message: {
          isTodo: true,
          formId: form.id,
          copyKey: "education.feedback_request.instructor_exit",
          vars: { itemTitle: offering.title },
          link: `/forms/fill/${form.publicToken}${linkQuery}`,
        },
        recipients: [{ userId: instructor.userId }],
      });
    } catch (err) {
      console.error("exit survey request failed", {
        userId: instructor.userId,
        offeringId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

/** Stable order keyed by submission id so results can't be correlated with
 *  roster order; simple string hash, no randomness (deterministic renders). */
function anonymousOrder(a: { id: string }, b: { id: string }): number {
  const h = (s: string) => {
    let x = 0;
    for (let i = 0; i < s.length; i += 1) x = (x * 31 + s.charCodeAt(i)) | 0;
    return x;
  };
  return h(a.id) - h(b.id);
}

/**
 * Feedback results for the manage tab. Instructors see anonymized rows in a
 * stable shuffled order; Core (moderation escape hatch) may include
 * identities via `includeIdentities`.
 */
export async function listFeedbackResults(args: {
  offeringId: string;
  slot: string;
  sessionId?: string | null;
  includeIdentities: boolean;
}) {
  const binding = await prisma.educationFormBinding.findUnique({
    where: { offeringId_slot: { offeringId: args.offeringId, slot: args.slot } },
    select: { form: { select: { id: true, name: true } } },
  });
  if (!binding) return null;

  const submissions = await prisma.formSubmission.findMany({
    where: {
      formId: binding.form.id,
      slot: args.slot,
      educationOfferingId: args.offeringId,
      ...(args.sessionId ? { educationSessionId: args.sessionId } : {}),
    },
    select: {
      id: true,
      answers: true,
      formVersion: { select: { versionNumber: true, questions: true } },
      user: { select: { firstName: true, lastName: true } },
    },
  });
  const graded = submissions.map((s) => ({
    formVersion: {
      versionNumber: s.formVersion.versionNumber,
      questions: (s.formVersion.questions as unknown as Question[]) ?? [],
    },
    answers: (s.answers as Record<string, unknown>) ?? {},
  }));
  const grid = await buildResponseGrid(graded);
  const questions = unionQuestions(graded.map((g) => g.formVersion));
  const refLabels = await buildAnswerLabelMaps(
    questions,
    graded.map((g) => g.answers),
  );

  // Response rate: who was asked vs who answered. Session feedback goes to
  // attendees marked Present; the instructor exit survey goes to instructors.
  let eligible = 0;
  if (args.slot === SESSION_FEEDBACK_SLOT && args.sessionId) {
    eligible = await prisma.educationAttendance.count({
      where: { sessionId: args.sessionId, status: "Present" },
    });
  } else if (args.slot === INSTRUCTOR_EXIT_SLOT) {
    eligible = await prisma.instructorAssignment.count({
      where: { offeringId: args.offeringId },
    });
  }

  const rowsById = new Map(submissions.map((s, i) => [s.id, grid.rowsBySubmission[i]]));
  return {
    formName: binding.form.name,
    responded: submissions.length,
    eligible,
    summary: summarizeResponses(
      questions,
      graded.map((g) => g.answers),
      refLabels,
    ),
    submissions: submissions.sort(anonymousOrder).map((s) => ({
      id: s.id,
      rows: rowsById.get(s.id) ?? [],
      submitterName:
        args.includeIdentities && s.user
          ? `${s.user.firstName} ${s.user.lastName}`.trim()
          : null,
    })),
  };
}

async function applyFormBinding(args: {
  offeringId: string;
  slot: string;
  formId: string | null;
  actorId: string;
  allowMove?: boolean;
  request?: Request;
}, tx?: EventTx): Promise<{ ok: true } | { error: string; status: number; needsMove?: boolean }> {
  if (args.slot !== SESSION_FEEDBACK_SLOT && args.slot !== INSTRUCTOR_EXIT_SLOT)
    return { error: "Unknown feedback slot", status: 400 };
  if (args.formId) {
    const claimed = await claimForm({
      formId: args.formId,
      selfKey: `education-feedback:${args.offeringId}:${args.slot}`,
      allowMove: args.allowMove,
      actorId: args.actorId,
      request: args.request,
    });
    if (!claimed.ok) return { error: claimed.error, status: claimed.status, needsMove: claimed.needsMove };
  }
  await withEventsTx(tx, async (db) => {
    if (!args.formId) {
      await db.educationFormBinding.deleteMany({
        where: { offeringId: args.offeringId, slot: args.slot },
      });
    } else {
      await db.educationFormBinding.upsert({
        where: {
          offeringId_slot: { offeringId: args.offeringId, slot: args.slot },
        },
        create: {
          offeringId: args.offeringId,
          slot: args.slot,
          formId: args.formId,
          updatedById: args.actorId,
        },
        update: { formId: args.formId, updatedById: args.actorId },
      });
    }
    await emitOfferingUpdated(db, {
      offeringId: args.offeringId,
      fields: [`formBinding:${args.slot}`],
      actorId: args.actorId,
      request: args.request,
    });
  });
  await logAuditEvent({
    action: "education.form-binding.set",
    userId: args.actorId,
    targetId: args.offeringId,
    metadata: { slot: args.slot, formId: args.formId },
  });
  return { ok: true };
}

/** Bind/unbind a form to a feedback slot (manager-gated at the route). */
export async function setFormBinding(
  ...args: Parameters<typeof applyFormBinding>
): ReturnType<typeof applyFormBinding> {
  const formId = args[0].formId;
  return formId ? withFormLock(formId, () => applyFormBinding(...args)) : applyFormBinding(...args);
}
