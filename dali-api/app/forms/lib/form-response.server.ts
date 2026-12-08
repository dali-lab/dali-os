import { prisma } from "~/lib/db.server";
import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { removePartnerApplication } from "~/partners/lib/partner-application-delete.server";
import type { Question } from "~/types";
import {
  buildPublicForm,
  formFillAccess,
  questionsAsServed,
  TERM_BINDING_SELECT,
  validateAnswers,
  type PublicForm,
} from "./public-form";
import { formUsages, managingUsage } from "./form-usages.server";
import { isFormOpen } from "./form-publish.server";
import {
  RESPONSE_LOCK_SELECT,
  responseDeletePlan,
  responseLockReason,
} from "./response-lock";

type Failure = { error: string; status: number };

function presentOnly(fields: Record<string, string | null>): Record<string, Prisma.InputJsonValue> {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v != null)) as Record<string, string>;
}

const NOT_FOUND: Failure = { error: "Response not found.", status: 404 };

/** Owner delete of one response, plus what it fed (bids, intent, the
 *  application it carried). A hard delete: the person can fill again. */
export async function deleteFormResponse(args: {
  formId: string;
  submissionId: string;
  actorId: string;
  request?: Request;
}): Promise<{ ok: true } | Failure> {
  const submission = await prisma.formSubmission.findFirst({
    where: { id: args.submissionId, formId: args.formId },
    select: {
      id: true,
      userId: true,
      formVersionId: true,
      ...RESPONSE_LOCK_SELECT,
    },
  });
  if (!submission) return NOT_FOUND;
  const plan = responseDeletePlan(submission);
  if (plan.blocked) {
    return { error: `This response can't be deleted. ${plan.blocked}`, status: 409 };
  }

  const { userId, staffingCycleId, slot } = submission;
  const partnerApplicationId = submission.partnerApplication?.id ?? null;
  const educationApplicationId = submission.educationApplication?.id ?? null;
  await withEvents(async (tx) => {
    if (userId && staffingCycleId && slot === "project-bids") {
      await tx.staffingPreference.deleteMany({ where: { userId, staffingCycleId } });
    }
    if (userId && staffingCycleId && slot === "intent-to-work") {
      await tx.intentToWork.deleteMany({ where: { userId, staffingCycleId } });
    }
    if (partnerApplicationId) {
      await removePartnerApplication(tx, partnerApplicationId, args.actorId, args.request);
    }
    if (educationApplicationId) {
      await tx.educationApplicationAnswer.deleteMany({
        where: { applicationId: educationApplicationId },
      });
      await tx.educationApplication.delete({ where: { id: educationApplicationId } });
    }
    await tx.formSubmission.delete({ where: { id: submission.id } });
    await emit(tx, {
      type: "form.response_deleted",
      entityId: args.formId,
      actor: memberActor(args.actorId),
      data: { submissionId: submission.id },
      auditMetadata: presentOnly({
        respondentId: userId,
        formVersionId: submission.formVersionId,
        staffingCycleId,
        slot,
        partnerApplicationId,
        educationApplicationId,
      }),
      request: args.request,
    });
  });
  return { ok: true };
}

export type EditableResponse = {
  form: NonNullable<Awaited<ReturnType<typeof formForEdit>>>;
  submission: { id: string; answers: Record<string, unknown> };
  version: { id: string; questions: unknown; intro: string | null; updatedAt: Date };
};

async function formForEdit(token: string) {
  return prisma.form.findUnique({
    where: { publicToken: token },
    select: {
      id: true,
      name: true,
      published: true,
      closesAt: true,
      oneResponsePerMember: true,
      allowResponseEdit: true,
      page: { select: { iconEmoji: true } },
      cycleBindings: { select: TERM_BINDING_SELECT },
    },
  });
}

/** Every gate for editing one's own response, shared by the fill page and the
 *  PATCH endpoint so the page never offers an edit the endpoint would refuse. */
export async function loadEditableResponse(args: {
  token: string;
  userId: string | null;
  request?: Request;
}): Promise<({ ok: true } & EditableResponse) | Failure> {
  const form = await formForEdit(args.token);
  if (!form || !isFormOpen(form)) {
    return { error: "Form not found for this link.", status: 404 };
  }
  if (!args.userId) return { error: "Sign in to edit your response.", status: 401 };
  if ((await formFillAccess(form, args.userId, args.request)) !== "ok") {
    return { error: "You don't have access to this form.", status: 403 };
  }
  if (!form.allowResponseEdit || !form.oneResponsePerMember) {
    return { error: "This form doesn't allow editing a response.", status: 403 };
  }
  if (managingUsage(await formUsages(form.id))) {
    return { error: "This form doesn't allow editing a response.", status: 403 };
  }

  const submission = await prisma.formSubmission.findFirst({
    where: { formId: form.id, userId: args.userId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      answers: true,
      formVersion: {
        select: { id: true, questions: true, intro: true, updatedAt: true },
      },
      ...RESPONSE_LOCK_SELECT,
    },
  });
  if (!submission) return NOT_FOUND;
  if (responseLockReason(submission)) {
    return { error: "This response can't be edited.", status: 409 };
  }

  return {
    ok: true,
    form,
    submission: {
      id: submission.id,
      answers: (submission.answers as Record<string, unknown>) ?? {},
    },
    version: submission.formVersion,
  };
}

/** Stored answers in the string-valued shape the fill UI keeps. Arrays
 *  (checkboxes, multi-file answers) go back to their JSON-string form. */
export function answersToFillState(
  questions: Question[],
  answers: Record<string, unknown>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const q of questions) {
    const v = answers[q.key];
    if (typeof v === "string") out[q.key] = v;
    else if (typeof v === "number") out[q.key] = String(v);
    else if (Array.isArray(v)) out[q.key] = JSON.stringify(v);
  }
  return out;
}

/** The form as the respondent originally answered it (their own version, not
 *  the latest), plus their answers in fill state. */
export async function loadResponseForEditing(args: {
  token: string;
  userId: string;
  request?: Request;
}): Promise<{ form: PublicForm; answers: Record<string, string> } | Failure> {
  const loaded = await loadEditableResponse(args);
  if ("error" in loaded) return loaded;
  const form = await buildPublicForm(loaded.form, loaded.version, args.userId);
  return {
    form,
    answers: answersToFillState(form.questions, loaded.submission.answers),
  };
}

/** Replace the respondent's own answers. Posted answers merge over stored
 *  ones, then validate against the stored version. None of submitMemberForm's
 *  side effects run. */
export async function editOwnResponse(args: {
  token: string;
  userId: string | null;
  answers: Record<string, unknown>;
  request?: Request;
}): Promise<{ ok: true } | Failure> {
  const loaded = await loadEditableResponse(args);
  if ("error" in loaded) return loaded;

  const questions = questionsAsServed(
    (loaded.version.questions as unknown as Question[]) ?? [],
    loaded.form.cycleBindings,
    loaded.version.id,
  );
  const editable = new Set(
    questions
      .filter((q) => q.type !== "info" && q.type !== "pageBreak")
      .map((q) => q.key),
  );
  const posted = Object.fromEntries(
    Object.entries(args.answers).filter(([key]) => editable.has(key)),
  );
  const stored = loaded.submission.answers;
  const merged: Record<string, unknown> = { ...stored, ...posted };

  const bad = await validateAnswers(questions, merged, args.userId, stored);
  if (bad) return bad;

  await withEvents(async (tx) => {
    await tx.formSubmission.update({
      where: { id: loaded.submission.id },
      data: { answers: merged as object },
    });
    await emitResponseEdited(tx, {
      formId: loaded.form.id,
      actorId: args.userId!,
      submissionId: loaded.submission.id,
      formVersionId: loaded.version.id,
      request: args.request,
    });
  });
  return { ok: true };
}

/** The one place a response edit is recorded, for respondents and managers. */
export async function emitResponseEdited(
  tx: Parameters<typeof emit>[0],
  args: {
    formId: string;
    actorId: string;
    submissionId: string;
    formVersionId: string;
    auditMetadata?: Record<string, unknown>;
    request?: Request;
  },
): Promise<void> {
  await emit(tx, {
    type: "form.response_edited",
    entityId: args.formId,
    actor: memberActor(args.actorId),
    data: { submissionId: args.submissionId, formVersionId: args.formVersionId },
    ...(args.auditMetadata ? { auditMetadata: args.auditMetadata as never } : {}),
    request: args.request,
  });
}
