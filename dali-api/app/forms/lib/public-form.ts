// Token-addressed access to a *published* form, for the authenticated member
// fill route at /forms/fill/:token and its submit endpoint
// /api/forms/fill/:token. The submitter is always the session user (no
// name/email capture). Kept separate from forms-data.ts (which is staff-only)
// so the fill surface stays small and auditable.

import type { EventTx } from "~/lib/events/emit.server";
import { markMemberOnboarded } from "~/members/lib/member-onboarding.server";
import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { withEvents } from "~/lib/events/emit.server";
import { createFormSubmission } from "./form-submission.server";
import type { Question } from "~/types";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { normalizeQuestionBodies } from "~/lib/question-blocks.server";
import { resolveQuestionReferenceOptions } from "./question-reference-options";
import { dropHiddenAnswers } from "~/forms/lib/form-logic";
import { safeParseJsonString } from "./forms-data";
import { findMemberRecord } from "~/lib/roles";
import { fillAccessByPage } from "./form-access.server";
import { interpretBidForm } from "~/projects/lib/bid-form-interpreter";
import { validateBids, replaceBidSet } from "~/projects/lib/bid-validation";
import { interpretIntentForm } from "~/projects/lib/intent-form-interpreter";
import { replaceIntentSet } from "~/projects/lib/intent-validation";
import {
  parseColumnMapping,
  validateMapping,
  type ColumnMapping,
} from "~/projects/lib/slot-roles";
import { pickStaffingBinding, type Slot } from "~/projects/lib/form-slots";
import { interpolateVars } from "~/lib/template-variables";
import { resolveFormVariables } from "./form-variables";
import { isFormUploadKeyFor } from "~/lib/file-validation";
import { isUploadKeyIssuedToSomeoneElse } from "~/lib/upload-keys";
import {
  OTHER_ANSWER_MAX_LENGTH,
  isValidOtherText,
  fileCountError,
  maxFilesFor,
  parseFileAnswer,
  normalizeAnswerFormats,
  validateAnswerFormats,
} from "~/forms/lib/form-answers";
import {
  interpretProfileForm,
  type ProfileUpdate,
} from "~/members/lib/profile-form-interpreter";
import { clearOnboardingTask } from "~/members/lib/welcome.server";
import { isOnboardingProfileForm } from "~/members/lib/onboarding-form.server";
import { syncSlackUserId } from "~/slack/lib/slack-sync.server";
import { notifyFormSubmission, sendFormReceipt } from "./submission-notify.server";
import { resolvePrefill } from "./prefill.server";
import { isFormOpen } from "./form-publish.server";

export type PublicForm = {
  formId: string;
  name: string;
  iconEmoji?: string | null;
  versionId: string;
  // Fingerprint of the served version's content — the filler echoes it back on
  // submit so an in-place edit between load and submit is caught server-side.
  versionUpdatedAt: string;
  description: unknown;
  // Block JSON shown on the done screens in place of the default copy; null
  // when the author hasn't written one.
  confirmationMessage: unknown;
  questions: Question[];
  // Starting answers from the filler's own records, keyed by question key.
  prefill: Record<string, string>;
};

// Substitute the shared {{token}} merge variables into the text a member
// reads: label, description and static options. `info` block bodies are left
// alone (they're block JSON, not a string). Interpolation is read-time only —
// the stored version keeps the template, so re-binding the form to the next
// cycle re-resolves it without an edit.
function applyFormVariables(
  questions: Question[],
  termCode: string | null,
): Question[] {
  const vars = resolveFormVariables({ term: termCode });
  if (Object.keys(vars).length === 0) return questions;
  // Guarded per field: a stored question can carry an empty or missing label
  // (the builder renders those as "Untitled question"), and a blanket
  // interpolate would throw on the fill page for the whole form.
  const sub = (text: string) => interpolateVars(text, vars);
  return questions.map((q) => ({
    ...q,
    data: {
      ...q.data,
      ...(q.data.label ? { label: sub(q.data.label) } : {}),
      ...(q.data.description ? { description: sub(q.data.description) } : {}),
      ...(q.data.options ? { options: q.data.options.map(sub) } : {}),
    },
  }));
}

export const TERM_BINDING_SELECT = {
  slot: true,
  updatedAt: true,
  formVersionId: true,
  formVersion: { select: { versionNumber: true } },
  staffingCycle: { select: { term: { select: { code: true } } } },
} as const;

// The questions as a filler sees them. Submit validation must check this same
// text: an option written "Off in {{term}}" reaches the server as "Off in 27S".
// `servedVersionId` is the version being rendered, so {{term}} resolves from
// the binding that version collects for.
export function questionsAsServed<B extends { slot: string; updatedAt: Date; formVersionId?: string | null; formVersion: { versionNumber: number } | null; staffingCycle: { term: { code: string } } }>(
  questions: Question[],
  cycleBindings: B[] | undefined,
  servedVersionId?: string | null,
): Question[] {
  const termCode =
    pickStaffingBinding(cycleBindings ?? [], servedVersionId)?.staffingCycle
      .term.code ?? null;
  return applyFormVariables(questions, termCode);
}

// Resolve a public token to its form's latest version. Returns null when the
// token is unknown, the form is unpublished, or it has no versions yet —
// callers must treat all three as an indistinguishable 404 (don't leak which).
// `userId`, when given, is the authenticated member viewing the form. It's
// passed to reference-source resolution so member-scoped sources (e.g.
// "domains:my-eligibility") can populate. On the public/unauthenticated path
// it's absent and those sources resolve to an empty option list.
export async function loadPublicForm(
  token: string,
  userId?: string | null,
): Promise<PublicForm | null> {
  if (!token) return null;
  const form = await prisma.form.findUnique({
    where: { publicToken: token },
    select: {
      id: true,
      name: true,
      published: true,
      closesAt: true,
      confirmationMessage: true,
      page: { select: { iconEmoji: true } },
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
        select: { id: true, questions: true, intro: true, updatedAt: true },
      },
      // Only to resolve {{term}} in the question text: the cycle this form
      // collects for names the term, which is what lets one staffing form be
      // reused every round. Same picker the gate uses, so the term a member
      // reads and the cycle their answers land in can't disagree.
      cycleBindings: { select: TERM_BINDING_SELECT },
    },
  });
  if (!form || !isFormOpen(form)) return null;
  const version = form.versions[0];
  if (!version) return null;

  return buildPublicForm(form, version, userId);
}

// A form's served shape for one version row: `reference` questions get their
// live choices, {{term}} is substituted, and legacy ProseMirror intros become
// block JSON. loadPublicForm serves the latest version; the response editor
// serves the version the submission was recorded against.
export async function buildPublicForm(
  form: {
    id: string;
    name: string;
    confirmationMessage?: string | null;
    page: { iconEmoji: string | null } | null;
    cycleBindings: Parameters<typeof questionsAsServed>[1];
  },
  version: { id: string; questions: unknown; intro: string | null; updatedAt: Date },
  userId?: string | null,
): Promise<PublicForm> {
  const questions = (version.questions as unknown as Question[]) ?? [];

  // `reference` questions store only a source key; resolve the live choices
  // now so the fill UI can render them. Done in parallel; non-reference
  // questions pass through untouched.
  const resolved = await Promise.all(
    questions.map(async (q) => {
      if (q.type !== "reference") return q;
      const options = await resolveQuestionReferenceOptions(q, userId);
      return { ...q, data: { ...q.data, referenceOptions: options } };
    }),
  );

  return {
    formId: form.id,
    name: form.name,
    iconEmoji: form.page?.iconEmoji ?? null,
    versionId: version.id,
    versionUpdatedAt: version.updatedAt.toISOString(),
    // Versions may hold legacy ProseMirror JSON — convert on read so fill
    // surfaces only ever see block JSON.
    description: ensureBlocks(safeParseJsonString(version.intro)),
    confirmationMessage: form.confirmationMessage
      ? ensureBlocks(safeParseJsonString(form.confirmationMessage))
      : null,
    questions: questionsAsServed(normalizeQuestionBodies(resolved), form.cycleBindings, version.id),
    prefill: await resolvePrefill(resolved, userId ?? null),
  };
}

// Shared answer validation for the authenticated submit paths (member fills,
// the partner apply flow, and the education apply flow, which validates
// against an offering-bound form without going through the public token
// path). Returns an error result, or null when the answers are valid.
export async function validateAnswers(
  allQuestions: Question[],
  answers: Record<string, unknown>,
  // Null on anonymous (Public-audience) fills — member-scoped reference
  // sources then resolve to [] and their answers can't validate.
  userId: string | null,
  // Answers already stored on the response being edited. A `reference` answer
  // that still equals its stored value skips the live option check: the project
  // may have ended since, and that shouldn't block fixing a typo elsewhere.
  stored?: Record<string, unknown>,
): Promise<{ error: string; status: number } | null> {
  // Answers to questions a rule hid are dropped first, in place, so a hidden
  // question can neither fail a check nor reach storage.
  const questions = dropHiddenAnswers(allQuestions, answers);

  // Checkbox answers arrive as a JSON-stringified array (the fill UIs keep
  // string-valued state); parse, validate against the question's options, and
  // normalize IN PLACE so every caller (member fill, education apply, partner
  // apply) persists a real string[] in the answers JSON. Runs before the
  // required pass so a '[]' payload normalizes to [] and is caught as empty.
  for (const q of questions) {
    if (q.type !== "checkbox") continue;
    const raw = answers[q.key];
    if (raw == null || raw === "") continue; // unanswered — required pass handles it
    let parsed: unknown = raw;
    if (typeof raw === "string") {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = undefined;
      }
    }
    if (
      !Array.isArray(parsed) ||
      !parsed.every((v): v is string => typeof v === "string")
    ) {
      return {
        error: `"${q.data.label}": couldn't read the selected options.`,
        status: 400,
      };
    }
    const allowed = new Set(q.data.options ?? []);
    const others = parsed.filter((v) => !allowed.has(v));
    if (others.length > 0 && !q.data.allowOther) {
      return {
        error: `"${q.data.label}": that choice is no longer available.`,
        status: 400,
      };
    }
    if (others.length > 1 || (others.length === 1 && !isValidOtherText(others[0]))) {
      return {
        error: `"${q.data.label}": a write-in answer can't be blank or over ${OTHER_ANSWER_MAX_LENGTH} characters.`,
        status: 400,
      };
    }
    answers[q.key] = [...new Set(parsed)];
  }

  for (const q of questions) {
    if (q.type !== "file") continue;
    if (stored && answers[q.key] === stored[q.key]) continue;
    const keys = [...new Set(parseFileAnswer(answers[q.key]))];
    if (keys.length === 0) {
      delete answers[q.key];
      continue;
    }
    const max = maxFilesFor(q);
    const countError = fileCountError(q, keys.length);
    if (countError) return { error: `"${q.data.label}": ${countError}`, status: 400 };
    // Keys already on the response pass as-is, so an older upload survives an edit.
    const kept = new Set(parseFileAnswer(stored?.[q.key]));
    const uploadedHere = (k: string) => isFormUploadKeyFor(k, q.key) && !isUploadKeyIssuedToSomeoneElse(k, userId);
    if (keys.some((k) => !kept.has(k) && !uploadedHere(k))) {
      return { error: `"${q.data.label}": a file didn't upload. Add it again.`, status: 400 };
    }
    answers[q.key] = max > 1 ? keys : keys[0];
  }

  const formatErrors = validateAnswerFormats(questions, answers);
  if (formatErrors.length > 0) return { error: formatErrors[0].message, status: 400 };
  normalizeAnswerFormats(questions, answers);

  for (const q of questions) {
    if (!q.required) continue;
    const v = answers[q.key];
    const empty =
      v == null ||
      v === "" ||
      (Array.isArray(v) && v.length === 0) ||
      (typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0);
    if (!empty) continue;
    if (q.type === "reference") {
      const options = await resolveQuestionReferenceOptions(q, userId);
      if (options.length === 0) continue;
    }
    return { error: `"${q.data.label}" is required.`, status: 400 };
  }

  // Re-resolve `reference` questions server-side and reject any answer that
  // isn't a currently-valid option. Never trust the client's option list —
  // the source may have changed since the form was rendered.
  for (const q of questions) {
    if (q.type !== "reference") continue;
    const answer = answers[q.key];
    if (answer == null || answer === "") continue; // required-ness handled above
    if (stored && answer === stored[q.key]) continue;
    const options = await resolveQuestionReferenceOptions(q, userId);
    if (!options.some((o) => o.value === answer)) {
      return {
        error: `"${q.data.label}": that choice is no longer available.`,
        status: 400,
      };
    }
  }
  return null;
}

// A member's prior ORDINARY submission of this form: attributed to them and
// carrying no staffing/education scope. This where-clause DEFINES what the
// oneResponsePerMember toggle gates — slot-bound fills (project-bids /
// intent-to-work / level-up) and education fills are excluded because those
// keep replace / per-session semantics regardless of the toggle.
export async function existingOrdinarySubmission(
  formId: string,
  userId: string,
): Promise<{ id: string; createdAt: Date } | null> {
  return prisma.formSubmission.findFirst({
    where: {
      formId,
      userId,
      slot: null,
      staffingCycleId: null,
      educationOfferingId: null,
      educationSessionId: null,
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, createdAt: true },
  });
}

// The one-and-done refusal, shared by the read gate and the write race below
// so the member sees the same sentence either way.
const ALREADY_FILLED = {
  error: "You've already filled out this form.",
  status: 409,
} as const;

// Race backstop for a bound slot: two in-flight submits can both pass the read
// gate, and @@unique([userId, staffingCycleId, slot]) then rejects the loser
// with P2002. The row is refused either way — map it to the same 409 so the
// second tab reads "already filled" instead of a 500.
async function recordBoundSubmission(
  write: () => Promise<void>,
): Promise<{ ok: true } | { error: string; status: number }> {
  try {
    await write();
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") return { ...ALREADY_FILLED };
    throw e;
  }
  return { ok: true };
}

// The cycles a form is bound to for one slot with the version being served,
// read off bindings already in hand (both callers select them to pick the
// binding), so the gate costs no extra query. boundSlotCycleIds is the same
// set from a formId. A binding pinned to a different version is another
// round's — a submission under it doesn't block filling this one.
function cycleIdsForSlot(
  bindings: {
    slot: string;
    formVersionId?: string | null;
    staffingCycle: { id: string };
  }[],
  slot: string,
  servedVersionId?: string | null,
): string[] {
  return bindings
    .filter((b) => b.slot === slot)
    .filter(
      (b) =>
        !servedVersionId ||
        b.formVersionId == null ||
        b.formVersionId === servedVersionId,
    )
    .map((b) => b.staffingCycle.id);
}

// The member's earliest submission for a bound staffing slot (intent-to-work /
// project-bids / level-up). Backs both the submit-time 409 gate and the
// fill-page "already filled" panel.
//
// Takes EVERY cycle the form is bound to for the slot, not just the one this
// fill would record against. The @@unique on FormSubmission is per cycle, so a
// form bound to two cycles (or re-bound to a new one) leaves the member's old
// row under the old cycle — keying on the single picked cycle let them fill it
// a second time, and the index couldn't catch the duplicate.
export async function existingBoundSubmission(
  userId: string,
  staffingCycleIds: string[],
  slot: string,
): Promise<{ id: string; createdAt: Date } | null> {
  if (staffingCycleIds.length === 0) return null;
  return prisma.formSubmission.findFirst({
    where: { userId, staffingCycleId: { in: staffingCycleIds }, slot },
    orderBy: { createdAt: "asc" },
    select: { id: true, createdAt: true },
  });
}

// Loader-side twin of submitMemberForm's 409 gate: the fill page uses this to
// show the "already filled out" panel instead of the form. Must mirror the
// submit gate exactly — same binding detection, same where-clauses. Bound
// staffing forms are one-and-done (independent of oneResponsePerMember);
// ordinary forms block only when oneResponsePerMember is set.
export async function ordinaryFillBlock(
  formId: string,
  userId: string,
): Promise<{ at: Date } | null> {
  const form = await prisma.form.findUnique({
    where: { id: formId },
    select: {
      oneResponsePerMember: true,
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
        select: { id: true },
      },
      cycleBindings: {
        select: {
          slot: true,
          updatedAt: true,
          formVersionId: true,
          formVersion: { select: { versionNumber: true } },
          staffingCycle: { select: { id: true, termId: true } },
        },
      },
    },
  });
  if (!form) return null;
  const servedVersionId = form.versions[0]?.id ?? null;
  const bound = pickStaffingBinding(form.cycleBindings, servedVersionId);
  if (bound) {
    const existing = await existingBoundSubmission(
      userId,
      [
        ...new Set([
          ...cycleIdsForSlot(form.cycleBindings, bound.slot, servedVersionId),
          bound.staffingCycle.id,
        ]),
      ],
      bound.slot,
    );
    return existing ? { at: existing.createdAt } : null;
  }
  if (!form.oneResponsePerMember) return null;
  const existing = await existingOrdinarySubmission(formId, userId);
  return existing ? { at: existing.createdAt } : null;
}

// Just enough of a published form to decide who may fill it — queried before
// any session handling, and cheap enough for the submit endpoint to reuse
// (unlike loadPublicForm, which resolves reference options per question).
// Null when the token is unknown or the form is unpublished.
export type FormAccessMeta = {
  id: string;
  name: string;
};

export async function formAccessMeta(
  token: string,
): Promise<FormAccessMeta | null> {
  const form = await prisma.form.findUnique({
    where: { publicToken: token },
    select: { id: true, name: true, published: true, closesAt: true },
  });
  if (!form || !isFormOpen(form)) return null;
  return { id: form.id, name: form.name };
}

export type ClosedFormMeta = FormAccessMeta & { closedAt: Date | null };

export async function closedFormMeta(token: string): Promise<ClosedFormMeta | null> {
  const form = await prisma.form.findUnique({
    where: { publicToken: token },
    select: { id: true, name: true, published: true, closesAt: true },
  });
  if (!form || isFormOpen(form)) return null;
  const closedAt = form.closesAt && form.closesAt <= new Date() ? form.closesAt : null;
  return { id: form.id, name: form.name, closedAt };
}

export type FillAccess = "ok" | "login" | "denied";

// The single fill gate — the fill loader, the submit action, the bound-form
// app lock, and "Forms for you" all call this so their decisions can't drift.
// `userId` is null when there is no session.
export async function formFillAccess(
  form: Pick<FormAccessMeta, "id">,
  userId: string | null,
  request?: Request,
): Promise<FillAccess> {
  return fillAccessByPage(form.id, userId, request);
}

// "Forms for you" (member Home): published + listed forms the viewer may
// fill. Listing is opt-in per form (Form.listed) — page access
// controls who CAN fill, listed controls whether the form is discoverable
// at all; unlisted forms stay reachable only by link. One-response forms the
// member already submitted are dropped (no point nudging them toward the
// "already filled out" panel).
export type ListedForm = { id: string; name: string; fillUrl: string };

export async function listedFormsFor(userId: string, request?: Request): Promise<ListedForm[]> {
  const forms = await prisma.form.findMany({
    where: {
      listed: true,
      published: true,
      publicToken: { not: null },
      OR: [{ closesAt: null }, { closesAt: { gt: new Date() } }],
    },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      publicToken: true,
      oneResponsePerMember: true,
    },
  });

  // Per-form access + already-submitted checks are independent, so resolve them
  // concurrently rather than in a sequential await loop. This runs in the Home
  // loader; listing is opt-in so the set is usually a handful, but the loop is
  // the same serial-round-trip shape as the sidebar Favorites N+1 and grows with
  // the number of listed forms. `forms` stays ordered by name; we keep that order.
  const checks = await Promise.all(
    forms.map(async (form) => {
      if ((await formFillAccess(form, userId, request)) !== "ok") return false;
      if (
        form.oneResponsePerMember &&
        (await existingOrdinarySubmission(form.id, userId))
      ) {
        return false;
      }
      return true;
    }),
  );

  return forms
    .filter((_, i) => checks[i])
    .map((form) => ({
      id: form.id,
      name: form.name,
      fillUrl: `/forms/fill/${form.publicToken}`,
    }));
}

export type MemberSubmitResult =
  | { ok: true }
  | { error: string; status: number };

// The version a submission should record against: the client-provided id
// when it still exists on this form, else the latest — the form may have
// been re-versioned between page load and submit, and that shouldn't
// hard-fail the fill. Null only when the form has no versions at all.
async function resolveSubmitVersion(form: {
  id: string;
  versions: { id: string; questions: unknown }[];
}): Promise<{ id: string; questions: unknown } | null> {
  if (form.versions[0]) return form.versions[0];
  return prisma.formVersion.findFirst({
    where: { formId: form.id },
    orderBy: { versionNumber: "desc" },
    select: { id: true, questions: true },
  });
}

// Not-yet-used versions can be edited in place, so a filler's loaded copy can
// go stale between page load and submit. When the client sends the fingerprint
// (updatedAt) it captured at load, reject the submit if the version was edited
// or removed since — recording answers keyed to questions that no longer exist
// would silently corrupt the response. Programmatic callers omit the
// fingerprint (they target latest by construction) and skip this check.
// `loaded` is the version row filtered to the client's versionId (empty if it
// no longer exists). Returns an error result to return, or null to proceed.
function staleVersionError(
  loaded: { updatedAt: Date } | undefined,
  fingerprint: string | undefined,
): { error: string; status: number } | null {
  if (!fingerprint) return null;
  if (!loaded || loaded.updatedAt.toISOString() !== fingerprint) {
    return {
      error: "This form changed while you were filling it in. Reload to see the latest version.",
      status: 409,
    };
  }
  return null;
}

// Anonymous (Public general access) submit: records a plain, unattributed row with
// the client IP for abuse tracing. Deliberately none of the member-path side
// effects — no todo closing, no one-response gate (no identity to key on),
// no profile/staffing/education interpretation even when the form happens to
// be slot-bound.
export async function submitAnonymousForm(args: {
  token: string;
  versionId: string;
  // Fingerprint (FormVersion.updatedAt ISO) captured when the filler loaded the
  // form; when present, a mismatch means the version was edited underneath them.
  versionUpdatedAt?: string;
  answers: Record<string, unknown>;
  submitterIp: string | null;
}): Promise<MemberSubmitResult> {
  const form = await prisma.form.findUnique({
    where: { publicToken: args.token },
    select: {
      id: true,
      published: true,
      closesAt: true,
      versions: {
        where: { id: args.versionId },
        select: { id: true, questions: true, updatedAt: true },
      },
      cycleBindings: { select: TERM_BINDING_SELECT },
    },
  });
  if (!form || !isFormOpen(form)) {
    return { error: "Form not found for this link.", status: 404 };
  }
  // Defense-in-depth: this is the only entry point that creates unattributed
  // rows, so it enforces its own precondition even though the action gates
  // with formFillAccess first.
  if ((await fillAccessByPage(form.id, null)) !== "ok") {
    return { error: "This form requires signing in.", status: 403 };
  }
  const stale = staleVersionError(form.versions[0], args.versionUpdatedAt);
  if (stale) return stale;
  const version = await resolveSubmitVersion(form);
  if (!version) {
    return { error: "This form has no questions yet.", status: 404 };
  }

  const questions = (version.questions as unknown as Question[]) ?? [];
  const bad = await validateAnswers(
    questionsAsServed(questions, form.cycleBindings, version.id),
    args.answers,
    null,
  );
  if (bad) return bad;

  const created = await createFormSubmission(undefined, {
    data: {
      formId: form.id,
      formVersionId: version.id,
      userId: null,
      answers: args.answers as object,
      submitterIp: args.submitterIp,
    },
    select: { id: true },
  });
  await notifyFormSubmission({ formId: form.id });
  await sendFormReceipt({ formId: form.id, submissionId: created.id });
  return { ok: true };
}

// Authenticated member submit. Unlike the public path this has a trustworthy
// `userId`, which is what makes form-driven Project Bids possible: when the
// form is bound to a staffing cycle's "project-bids" slot, the answers are
// interpreted into StaffingPreference rows for THIS member (level resolved
// from their DomainEligibility) in the same transaction as the submission.
//
// Hard gate: if the form is a project-bids form and interpretation/validation
// fails, nothing is written and the member sees the reason — matching the
// existing api.project-bids.ts behaviour. A non-slot form just records the
// submission like the public path (but attributed to the member).
export async function submitMemberForm(args: {
  token: string;
  versionId: string;
  // Fingerprint (FormVersion.updatedAt ISO) captured when the filler loaded the
  // form; when present, a mismatch means the version was edited underneath them.
  versionUpdatedAt?: string;
  userId: string;
  answers: Record<string, unknown>;
  // Education feedback context (session feedback / instructor exit survey),
  // carried from the fill URL's ?session= / ?offering= params. Validated
  // server-side against EducationFormBinding — never trusted beyond the ids.
  education?: { sessionId?: string | null; offeringId?: string | null };
}): Promise<MemberSubmitResult> {
  const form = await prisma.form.findUnique({
    where: { publicToken: args.token },
    select: {
      id: true,
      name: true,
      published: true,
      closesAt: true,
      oneResponsePerMember: true,
      versions: {
        where: { id: args.versionId },
        select: { id: true, questions: true, updatedAt: true },
      },
      // Slot bindings tell us if this form drives a staffing flow. Resolved
      // server-side from the binding table — never trusted from the client.
      cycleBindings: { select: BOUND_CYCLE_BINDING_SELECT },
    },
  });
  if (!form) {
    return { error: "Form not found for this link.", status: 404 };
  }
  if (!form.published) {
    return {
      error: "This form isn't published — ask a staffing manager to publish it in Forms.",
      status: 404,
    };
  }
  if (!isFormOpen(form)) return { error: "This form is closed.", status: 404 };
  const stale = staleVersionError(form.versions[0], args.versionUpdatedAt);
  if (stale) return stale;
  const version = await resolveSubmitVersion(form);
  if (!version) {
    return { error: "This form has no questions yet.", status: 404 };
  }

  const questions = (version.questions as unknown as Question[]) ?? [];
  const bad = await validateAnswers(
    questionsAsServed(questions, form.cycleBindings, version.id),
    args.answers,
    args.userId,
  );
  if (bad) return bad;

  // Fired once after each success path's transaction commits (never inside
  // it) — best-effort creator notification, see submission-notify.server.
  let submissionId: string | null = null;
  const notifySubmitted = async () => {
    await notifyFormSubmission({ formId: form.id, submitterUserId: args.userId });
    if (submissionId) await sendFormReceipt({ formId: form.id, submissionId });
  };

  // Education feedback branch: an explicit session/offering context wins over
  // every other interpretation. The context re-derives the binding + the
  // submitter's authorization (enrolled / instructor); the submission records
  // its education scope, and ONLY the todo for this exact session/offering is
  // closed — one form serves N sessions, so the formId-wide closeFormTodos
  // below would wipe the other pending session todos.
  if (args.education?.sessionId || args.education?.offeringId) {
    const { educationFillContext, closeEducationFormTodos } = await import(
      "~/education/lib/feedback.server"
    );
    const context = await educationFillContext({
      formId: form.id,
      userId: args.userId,
      sessionId: args.education.sessionId,
      offeringId: args.education.offeringId,
    });
    if (!context) {
      return {
        error: "This link isn't valid for you — ask the instructor for a fresh one.",
        status: 403,
      };
    }
    const linkQuery = context.sessionId
      ? `?session=${context.sessionId}`
      : `?offering=${context.offeringId}`;
    await withEvents(async (tx) => {
      submissionId = (
        await createFormSubmission(tx, {
        data: {
          formId: form.id,
          formVersionId: version.id,
          userId: args.userId,
          answers: args.answers as object,
          slot: context.slot,
          educationOfferingId: context.offeringId,
          educationSessionId: context.sessionId,
        },
          select: { id: true },
        })
      ).id;
      await closeEducationFormTodos(tx, {
        userId: args.userId,
        formId: form.id,
        linkQuery,
      });
    });
    await notifySubmitted();
    return { ok: true };
  }

  // Which staffing cycle (if any) this submission feeds is decided by the
  // form's own bindings, not the calendar's current term — see
  // pickStaffingBinding, which prefers bindings pinned to the version being
  // submitted and breaks a multi-cycle tie on the most recent binding.
  const staffingBinding = pickStaffingBinding(form.cycleBindings, version.id);

  if (!staffingBinding) {
    // One-response gate (ordinary fills only — the branches above/below keep
    // their own resubmission semantics). App-level check: FormSubmission has
    // no unique constraint, so a double-click race can still slip one extra
    // row through — acceptable for this surface.
    if (form.oneResponsePerMember) {
      const existing = await existingOrdinarySubmission(form.id, args.userId);
      if (existing) return { ...ALREADY_FILLED };
    }

    // The onboarding "New Member Profile" form IS the onboarding step: it writes
    // its answers onto the member's User profile fields (see profile-form-
    // interpreter) AND completes onboarding (stamps DALIMember.onboardedAt +
    // clears the persistent onboarding task). Everything else (Slack, calendar)
    // happens in earlier provisioning / the later party tour.
    // Members only: a non-member admitted by a SignedIn/Groups audience must
    // not write profile fields by submitting a form with the reserved name.
    const isProfileForm =
      (await isOnboardingProfileForm(form.id)) &&
      Boolean(await findMemberRecord(args.userId));
    let profileUpdate: ProfileUpdate | null = null;
    if (isProfileForm) {
      const interpreted = interpretProfileForm(args.answers);
      if (!interpreted.ok) return { error: interpreted.error, status: 400 };
      profileUpdate = interpreted.update;
    }

    // Ordinary member submission — record it, attributed to the member, and
    // close any "todo" notification that pointed them at this form so the
    // Home banner / Tasks count clears.
    await withEvents(async (tx) => {
      submissionId = (
        await createFormSubmission(tx, {
        data: {
          formId: form.id,
          formVersionId: version.id,
          userId: args.userId,
          answers: args.answers as object,
        },
          select: { id: true },
        })
      ).id;
      if (profileUpdate && Object.keys(profileUpdate).length > 0) {
        await tx.user.update({ where: { id: args.userId }, data: profileUpdate });
      }
      if (isProfileForm) {
        // Submitting the profile form finishes onboarding.
        await markMemberOnboarded(args.userId, new Date(), tx);
      }
      await closeFormTodos(tx, args.userId, form.id);
    });
    if (isProfileForm) {
      await clearOnboardingTask(args.userId);
      // Onboarding Slack-account sync: by now the member may have joined Slack
      // (e.g. via the welcome invite), so try to resolve + store their Slack
      // user id for future per-project channel invites. Best-effort.
      await syncSlackUserId(args.userId).catch(() => {});
    }
    await notifySubmitted();
    return { ok: true };
  }

  const recorded = await recordStaffingSubmission({
    form,
    version,
    questions,
    staffingBinding,
    userId: args.userId,
    answers: args.answers,
  });
  if ("error" in recorded) return recorded;
  submissionId = recorded.submissionId;
  await notifySubmitted();
  return { ok: true };
}

const BOUND_CYCLE_BINDING_SELECT = {
  slot: true,
  columnMapping: true,
  updatedAt: true,
  formVersionId: true,
  formVersion: { select: { versionNumber: true } },
  staffingCycle: {
    select: {
      id: true,
      termId: true,
      maxPreferencesPerMember: true,
      term: { select: { code: true } },
    },
  },
} as const;

type BoundCycleBinding = {
  slot: string;
  columnMapping: unknown;
  updatedAt: Date;
  formVersionId: string | null;
  formVersion: { versionNumber: number } | null;
  staffingCycle: {
    id: string;
    termId: string;
    maxPreferencesPerMember: number;
    term: { code: string };
  };
};

// Records a response to a form bound to a staffing slot and writes what it
// feeds (bids, intent) in the same transaction. Members submitting and
// staffing managers adding a response for someone both come through here.
async function recordStaffingSubmission(args: {
  form: { id: string; cycleBindings: BoundCycleBinding[] };
  version: { id: string };
  questions: Question[];
  staffingBinding: BoundCycleBinding;
  userId: string;
  answers: Record<string, unknown>;
  enteredById?: string | null;
}): Promise<{ ok: true; submissionId: string } | { error: string; status: number }> {
  const { staffingBinding } = args;
  let submissionId: string | null = null;
  // A bound staffing form ALWAYS records its raw submission — the slot's
  // board is a database view of submissions, not a fixed-shape record. The
  // saved column mapping is additive: when project/domain (or intent-status)
  // columns are mapped, those answers ALSO feed StaffingPreference /
  // IntentToWork so existing staffing logic stays fed. A missing, partial, or
  // since-broken mapping no longer rejects the member — it just produces no
  // staffing rows for this submission.
  const slot = staffingBinding.slot as Slot;
  const cycle = staffingBinding.staffingCycle;

  // One submission per member per bound slot. Unlike the ordinary branch this
  // isn't opt-in (oneResponsePerMember) — a bound staffing form is one-and-done,
  // so re-opening it after submitting shows the "already filled" panel. The
  // @@unique([userId, staffingCycleId, slot]) on FormSubmission is the race-safe
  // backstop; this check is the friendly 409.
  if (
    await existingBoundSubmission(
      args.userId,
      [
        ...new Set([
          ...cycleIdsForSlot(args.form.cycleBindings, slot, args.version.id),
          cycle.id,
        ]),
      ],
      slot,
    )
  ) {
    return { ...ALREADY_FILLED };
  }

  const mapping = parseColumnMapping(staffingBinding.columnMapping);
  const mapCheck = validateMapping(slot, args.questions, mapping);
  // A genuinely broken mapping (wrong question type, stale key) can't be
  // interpreted, but the submission still belongs in the database — record it
  // and skip the staffing feed rather than losing the member's answers.
  const feedStaffing = mapCheck.ok && mapping != null;

  if (slot === "project-bids") {
    const interpreted = feedStaffing
      ? interpretBidForm(args.answers, mapping as ColumnMapping)
      : { ok: true as const, bids: [] };
    // interpretBidForm no longer hard-fails; on the unexpected error shape
    // just skip the feed rather than reject the submission.
    const rawBids = interpreted.ok ? interpreted.bids : [];
    // validateBids resolves level from DomainEligibility and drops bids the
    // member isn't eligible for. Under the database model an eligibility
    // mismatch shouldn't discard the whole submission, so on failure we
    // record with no preference rows instead of erroring.
    const validated =
      rawBids.length > 0
        ? await validateBids(args.userId, cycle, rawBids)
        : { ok: true as const, bids: [] };
    const bidsToWrite = validated.ok ? validated.bids : [];

    const recorded = await recordBoundSubmission(() =>
      withEvents(async (tx) => {
        submissionId = (
          await createFormSubmission(tx, {
          data: {
            formId: args.form.id,
            formVersionId: args.version.id,
            userId: args.userId,
            staffingCycleId: cycle.id,
            enteredById: args.enteredById ?? null,
            slot: "project-bids",
            answers: args.answers as object,
          },
            select: { id: true },
          })
        ).id;
        // Replace (not merge) so a resubmission with fewer bids removes the
        // old ones; an empty set clears them, matching prior behaviour.
        await replaceBidSet(tx, args.userId, cycle.id, bidsToWrite);
        await closeFormTodos(tx, args.userId, args.form.id);
      }),
    );
    if ("error" in recorded) return recorded;
    return { ok: true, submissionId: submissionId! };
  }

  if (slot === "level-up") {
    const recorded = await recordBoundSubmission(() =>
      withEvents(async (tx) => {
        submissionId = (
          await createFormSubmission(tx, {
          data: {
            formId: args.form.id,
            formVersionId: args.version.id,
            userId: args.userId,
            staffingCycleId: cycle.id,
            enteredById: args.enteredById ?? null,
            slot,
            answers: args.answers as object,
          },
            select: { id: true },
          })
        ).id;
        await closeFormTodos(tx, args.userId, args.form.id);
      }),
    );
    if ("error" in recorded) return recorded;
    return { ok: true, submissionId: submissionId! };
  }

  // slot === "intent-to-work": one IntentToWork row per mapped term, when the
  // intent-status columns are mapped. Otherwise the submission is still
  // recorded with no intent rows.
  const termRows = await prisma.term.findMany({ select: { id: true } });
  const interpreted = feedStaffing
    ? interpretIntentForm(
        args.answers,
        mapping as ColumnMapping,
        termRows.map((t) => t.id),
        cycle.termId,
      )
    : { ok: true as const, rows: [] };
  const intentRows = interpreted.ok ? interpreted.rows : [];

  const recorded = await recordBoundSubmission(() =>
    withEvents(async (tx) => {
      submissionId = (
        await createFormSubmission(tx, {
        data: {
          formId: args.form.id,
          formVersionId: args.version.id,
          userId: args.userId,
          staffingCycleId: cycle.id,
          enteredById: args.enteredById ?? null,
          slot: "intent-to-work",
          answers: args.answers as object,
        },
          select: { id: true },
        })
      ).id;
      await replaceIntentSet(tx, args.userId, cycle.id, intentRows);
      await closeFormTodos(tx, args.userId, args.form.id);
    }),
  );
  if ("error" in recorded) return recorded;
  return { ok: true, submissionId: submissionId! };
}

// A staffing manager adds a response for a member who didn't fill the form
// themselves, e.g. intent someone gave in person. Same checks and staffing
// writes as a member's own submission, recorded with who entered it. Works
// while the form is closed. The caller checks the manager may manage staffing.
export async function submitStaffingFormFor(args: {
  staffingCycleId: string;
  slot: Slot;
  userId: string;
  enteredById: string;
  versionId: string;
  versionUpdatedAt?: string;
  answers: Record<string, unknown>;
  request?: Request;
}): Promise<{ ok: true; submissionId: string } | { error: string; status: number }> {
  const binding = await prisma.staffingCycleFormBinding.findUnique({
    where: { staffingCycleId_slot: { staffingCycleId: args.staffingCycleId, slot: args.slot } },
    select: { formId: true },
  });
  if (!binding) return { error: "No form is connected for this term.", status: 404 };
  const [form, member] = await Promise.all([
    prisma.form.findUnique({
      where: { id: binding.formId },
      select: {
        id: true,
        versions: {
          where: { id: args.versionId },
          select: { id: true, questions: true, updatedAt: true },
        },
        cycleBindings: { select: BOUND_CYCLE_BINDING_SELECT },
      },
    }),
    prisma.user.findFirst({
      where: { id: args.userId, daliMember: { isNot: null } },
      select: { id: true },
    }),
  ]);
  if (!form) return { error: "No form is connected for this term.", status: 404 };
  if (!member) return { error: "That member wasn't found.", status: 404 };
  const stale = staleVersionError(form.versions[0], args.versionUpdatedAt);
  if (stale) return stale;
  const version = await resolveSubmitVersion(form);
  if (!version) return { error: "This form has no questions yet.", status: 404 };
  const staffingBinding = form.cycleBindings.find(
    (b) => b.slot === args.slot && b.staffingCycle.id === args.staffingCycleId,
  )!;

  const questions = (version.questions as unknown as Question[]) ?? [];
  const bad = await validateAnswers(
    questionsAsServed(questions, form.cycleBindings, version.id),
    args.answers,
    args.userId,
  );
  if (bad) return bad;

  const recorded = await recordStaffingSubmission({
    form,
    version,
    questions,
    staffingBinding,
    userId: args.userId,
    answers: args.answers,
    enteredById: args.enteredById,
  });
  if ("error" in recorded) {
    return recorded.status === 409
      ? { error: "They already have a response for this term. Delete it first to replace it.", status: 409 }
      : recorded;
  }
  await logAuditEvent({
    action: "form.response.add",
    userId: args.enteredById,
    targetId: recorded.submissionId,
    metadata: { formId: form.id, slot: args.slot, memberId: args.userId },
    request: args.request,
  });
  return recorded;
}

// Mark the member's open announcement-todo notifications that pointed at this
// form as read. listOpenTasks / countOpenTasks treat any unread notification
// as an open task, so once these flip the Home banner item disappears and
// the sidebar count drops.
async function closeFormTodos(
  tx: Pick<typeof prisma, "notification">,
  userId: string,
  formId: string,
): Promise<void> {
  await tx.notification.updateMany({
    where: {
      recipientUserId: userId,
      readAt: null,
      formId,
      OR: [
        { kind: "SystemAnnouncement", isTodo: true },
        { eventType: "form.reminder" },
      ],
    },
    data: { readAt: new Date() },
  });
}
