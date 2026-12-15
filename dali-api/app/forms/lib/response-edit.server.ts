import { prisma } from "~/lib/db.server";
import { canManageStaffing } from "~/lib/roles";
import { fullName } from "~/lib/display";
import { withEvents } from "~/lib/events/emit.server";
import type { Question } from "~/types";
import { canBuildForm } from "./form-access.server";
import { answersToFillState, emitResponseEdited } from "./form-response.server";
import { buildPublicForm, questionsAsServed, TERM_BINDING_SELECT, validateAnswers, type PublicForm } from "./public-form";
import { RESPONSE_LOCK_SELECT, responseEditBlocked } from "./response-lock";
import { blocksForVersion, type RankedBlock } from "./ranked-blocks";
import { parseColumnMapping, validateMapping, type ColumnMapping } from "~/projects/lib/slot-roles";
import { interpretBidForm } from "~/projects/lib/bid-form-interpreter";
import { isSlot } from "~/projects/lib/form-slots";
import { replaceBidSet, validateBids } from "~/projects/lib/bid-validation";
import { planIntentResync } from "~/projects/lib/intent-form-interpreter";
import { replaceIntentSet } from "~/projects/lib/intent-validation";

type Failure = { error: string; status: number };

export const RESPONSE_EDIT_CONFLICT = "Someone else changed this response. Reload it to see their changes, then edit again.";

const SUBMISSION_SELECT = {
  id: true,
  formId: true,
  userId: true,
  answers: true,
  updatedAt: true,
  editedAt: true,
  submitterName: true,
  user: { select: { firstName: true, lastName: true } },
  editedBy: { select: { firstName: true, lastName: true } },
  formVersion: { select: { id: true, versionNumber: true, questions: true, intro: true, updatedAt: true } },
  form: {
    select: {
      id: true,
      name: true,
      rankedChoiceBlocks: true,
      page: { select: { iconEmoji: true } },
      cycleBindings: { select: TERM_BINDING_SELECT },
    },
  },
  ...RESPONSE_LOCK_SELECT,
} as const;

async function loadSubmission(submissionId: string) {
  return prisma.formSubmission.findUnique({ where: { id: submissionId }, select: SUBMISSION_SELECT });
}
type LoadedSubmission = NonNullable<Awaited<ReturnType<typeof loadSubmission>>>;

// Staffing responses follow the board's manager gate; every other response
// follows the form's own edit access. Responses that fed an application or
// education record stay read-only, as they are for deletion.
async function editGate(
  submission: LoadedSubmission,
  userId: string,
  request?: Request,
): Promise<Failure | null> {
  const blocked = responseEditBlocked(submission);
  if (blocked) return { error: `This response can't be edited. ${blocked}`, status: 409 };
  const allowed = submission.staffingCycleId
    ? await canManageStaffing(userId, request)
    : await canBuildForm(userId, submission.formId, request);
  return allowed ? null : { error: "You can't edit this response.", status: 403 };
}

export async function canEditResponse(submissionId: string, userId: string, request?: Request): Promise<boolean> {
  const submission = await loadSubmission(submissionId);
  return !!submission && (await editGate(submission, userId, request)) === null;
}

function versionQuestions(s: LoadedSubmission): Question[] {
  return questionsAsServed(
    (s.formVersion.questions as unknown as Question[]) ?? [],
    s.form.cycleBindings,
    s.formVersion.id,
  );
}

// A project or domain already on the response stays selectable even when it's
// no longer offered (ended, now left out), so editing something else never
// silently drops it.
async function keepStoredChoices(form: PublicForm, answers: Record<string, unknown>): Promise<PublicForm> {
  const missing = new Map<string, string>();
  for (const q of form.questions) {
    const v = answers[q.key];
    if (q.type !== "reference" || typeof v !== "string" || !v) continue;
    if (!(q.data.referenceOptions ?? []).some((o) => o.value === v)) missing.set(q.key, v);
  }
  if (missing.size === 0) return form;
  const ids = [...new Set(missing.values())];
  const [projects, domains] = await Promise.all([
    prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    prisma.domain.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } }),
  ]);
  const names = new Map<string, string>([
    ...projects.map((p) => [p.id, p.name] as const),
    ...domains.map((d) => [d.id, d.displayName] as const),
  ]);
  return {
    ...form,
    questions: form.questions.map((q) => {
      const v = missing.get(q.key);
      if (!v) return q;
      const label = `${names.get(v) ?? "Unknown choice"} (no longer offered)`;
      return { ...q, data: { ...q.data, referenceOptions: [...(q.data.referenceOptions ?? []), { value: v, label }] } };
    }),
  };
}

export type ResponseEditorData = {
  submissionId: string;
  respondent: string;
  form: PublicForm;
  versionNumber: number;
  answers: Record<string, string>;
  blocks: RankedBlock[] | null;
  baseUpdatedAt: string;
  edited: { at: string; by: string | null } | null;
};

export async function loadResponseEditor(args: {
  submissionId: string;
  userId: string;
  request?: Request;
}): Promise<ResponseEditorData | Failure> {
  const submission = await loadSubmission(args.submissionId);
  if (!submission) return { error: "Response not found.", status: 404 };
  const denied = await editGate(submission, args.userId, args.request);
  if (denied) return denied;

  const answers = (submission.answers as Record<string, unknown>) ?? {};
  const served = await buildPublicForm(submission.form, submission.formVersion, submission.userId);
  const form = await keepStoredChoices(served, answers);
  return {
    submissionId: submission.id,
    respondent: submission.user ? fullName(submission.user) : submission.submitterName ?? "Anonymous",
    form,
    versionNumber: submission.formVersion.versionNumber,
    answers: answersToFillState(form.questions, answers),
    blocks: blocksForVersion(submission.form.rankedChoiceBlocks, versionQuestions(submission)),
    baseUpdatedAt: submission.updatedAt.toISOString(),
    edited: submission.editedAt
      ? { at: submission.editedAt.toISOString(), by: submission.editedBy ? fullName(submission.editedBy) : null }
      : null,
  };
}

// Stored values count as already accepted when they move to another rank, so
// reordering never trips the live check on a project that's since been left out.
function acceptedStored(
  stored: Record<string, unknown>,
  merged: Record<string, unknown>,
  blocks: RankedBlock[] | null,
): Record<string, unknown> {
  if (!blocks) return stored;
  const storedChoices = new Set(blocks.map((b) => stored[b.choiceKey]).filter((v) => v != null && v !== ""));
  const out = { ...stored };
  for (const b of blocks) {
    if (storedChoices.has(merged[b.choiceKey])) out[b.choiceKey] = merged[b.choiceKey];
  }
  return out;
}

async function bindingMapping(staffingCycleId: string, slot: string): Promise<ColumnMapping | null> {
  const binding = await prisma.staffingCycleFormBinding.findUnique({
    where: { staffingCycleId_slot: { staffingCycleId, slot } },
    select: { columnMapping: true },
  });
  return parseColumnMapping(binding?.columnMapping ?? null);
}

export async function saveResponseEdit(args: {
  submissionId: string;
  userId: string;
  changes: Record<string, unknown>;
  baseUpdatedAt: string;
  request?: Request;
}): Promise<{ ok: true; updatedAt: string } | Failure> {
  const submission = await loadSubmission(args.submissionId);
  if (!submission) return { error: "Response not found.", status: 404 };
  const denied = await editGate(submission, args.userId, args.request);
  if (denied) return denied;
  if (submission.updatedAt.toISOString() !== args.baseUpdatedAt) {
    return { error: RESPONSE_EDIT_CONFLICT, status: 409 };
  }

  const questions = versionQuestions(submission);
  const editable = new Set(questions.filter((q) => q.type !== "info" && q.type !== "pageBreak").map((q) => q.key));
  const changes = Object.fromEntries(Object.entries(args.changes).filter(([key]) => editable.has(key)));
  if (Object.keys(changes).length === 0) return { ok: true, updatedAt: submission.updatedAt.toISOString() };

  const stored = (submission.answers as Record<string, unknown>) ?? {};
  const blocks = blocksForVersion(submission.form.rankedChoiceBlocks, questions);
  const merged: Record<string, unknown> = { ...stored, ...changes };
  const bad = await validateAnswers(questions, merged, submission.userId, acceptedStored(stored, merged, blocks));
  if (bad) return bad;

  const { userId: memberId, staffingCycleId, slot } = submission;
  const mapping = memberId && staffingCycleId && slot ? await bindingMapping(staffingCycleId, slot) : null;
  const feeds = mapping && slot && isSlot(slot) && validateMapping(slot, questions, mapping).ok ? mapping : null;

  let bids: Awaited<ReturnType<typeof validateBids>> | null = null;
  if (feeds && slot === "project-bids") {
    const cycle = await prisma.staffingCycle.findUnique({
      where: { id: staffingCycleId! },
      select: { id: true, termId: true, maxPreferencesPerMember: true },
    });
    const raw = interpretBidForm(merged, feeds);
    bids = cycle && raw.ok && raw.bids.length > 0 ? await validateBids(memberId!, cycle, raw.bids) : { ok: true, bids: [] };
  }
  let intent: ReturnType<typeof planIntentResync> | null = null;
  if (feeds && slot === "intent-to-work") {
    const [cycle, terms] = await Promise.all([
      prisma.staffingCycle.findUnique({ where: { id: staffingCycleId! }, select: { termId: true } }),
      prisma.term.findMany({ select: { id: true } }),
    ]);
    intent = planIntentResync([{ userId: memberId!, answers: merged }], feeds, terms.map((t) => t.id), cycle?.termId ?? null);
  }

  const now = new Date();
  const conflict = Symbol("conflict");
  try {
    await withEvents(async (tx) => {
      const updated = await tx.formSubmission.updateMany({
        where: { id: submission.id, updatedAt: submission.updatedAt },
        data: { answers: merged as object, editedAt: now, editedById: args.userId },
      });
      if (updated.count === 0) throw conflict;
      await tx.formSubmissionRevision.create({
        data: { submissionId: submission.id, editedById: args.userId, answers: stored as object },
      });
      if (bids?.ok) await replaceBidSet(tx, memberId!, staffingCycleId!, bids.bids);
      const intentSet = intent?.sets[0];
      if (intentSet) await replaceIntentSet(tx, memberId!, staffingCycleId!, intentSet.rows);
      await emitResponseEdited(tx, {
        formId: submission.formId,
        actorId: args.userId,
        submissionId: submission.id,
        formVersionId: submission.formVersion.id,
        auditMetadata: { changedKeys: Object.keys(changes), slot: slot ?? null, memberId: memberId ?? null },
        request: args.request,
      });
    });
  } catch (err) {
    if (err === conflict) return { error: RESPONSE_EDIT_CONFLICT, status: 409 };
    throw err;
  }
  const fresh = await prisma.formSubmission.findUnique({ where: { id: submission.id }, select: { updatedAt: true } });
  return { ok: true, updatedAt: (fresh?.updatedAt ?? now).toISOString() };
}
