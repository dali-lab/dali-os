// Shared loader/action logic for the Forms feature. The form editor and the
// unified Drive both drive form mutations through runFormsAction here; forms are
// organised by folderPageId (a Drive Page folder), not a separate folder tree.
//
// Forms store their question set in the shared `~/types` Question shape (the
// same one the hiring FormBuilderTab produces). FormVersion.questions is a
// JSON column, so adopting that shape needs no migration. FormVersion.intro
// (a String column) is repurposed to hold the builder's rich-text description
// as serialized ProseMirror JSON.

import { z } from "zod";
import { prisma, Prisma } from "~/lib/db.server";
import {
  createForm,
  deleteForm,
  renameForm,
  setFormAudience,
  setFormIcon,
  updateFormFields,
} from "./form-page.server";
import { createItem } from "~/drive/lib/drive-items.server";
import { createFormVersion, deleteFormVersion, updateFormVersion } from "./form-version.server";
import { memberActor, withEvents } from "~/lib/events/emit.server";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import type { Question } from "~/types";
import {
  isReferenceSourceKey,
  normalizeExcludedIds,
  referenceSourceAllowsExclusions,
  referenceSourceNeedsTerm,
} from "./reference-sources.shared";
import { isPrefillFieldKey, prefillFieldFits } from "./prefill-fields";
import { formDeletionBlockers, formUsages, managingUsage } from "./form-usages.server";
import { newPublicToken, recordFormPublishState, setFormPublished } from "./form-publish.server";
import { isGroupArchived, loadGroupArchiveContext } from "~/lib/groups.server";
import { isEmptyBlocks } from "~/lib/blocks";
import { isLayoutOnly } from "~/forms/lib/form-answers";
import { showIfProblems } from "~/forms/lib/form-logic";
import { mappedQuestionFeatures } from "./mapped-questions.server";
import { normalizeQuestionBodies } from "~/lib/question-blocks.server";
import { parseResultColumns, type ResultColumnEntry } from "./response-columns";
import { parseRankedBlocks, rankedBlocksProblem, type RankedBlock } from "./ranked-blocks";

function prefillFits(q: Question): boolean {
  const key = q.data.prefill;
  return key === undefined || (isPrefillFieldKey(key) && prefillFieldFits(key, q));
}

const QUESTION_TYPES: Question["type"][] = [
  "text",
  "textarea",
  "select",
  "radio",
  "scale",
  "date",
  "number",
  "email",
  "github_url",
  "figma_url",
  "drive_url",
  "file",
  "skills_rating",
  "checkbox",
  "reference",
  "info",
  "pageBreak",
];

function hasInfoBody(body: unknown): boolean {
  if (typeof body === "string") return body.trim().length > 0;
  return !isEmptyBlocks(body);
}

export function isQuestionArray(x: unknown): x is Question[] {
  return (
    Array.isArray(x) &&
    x.every(
      (q) =>
        q &&
        typeof q === "object" &&
        typeof (q as Question).key === "string" &&
        QUESTION_TYPES.includes((q as Question).type) &&
        typeof (q as Question).required === "boolean" &&
        !!(q as Question).data &&
        typeof (q as Question).data === "object" &&
        typeof (q as Question).data.label === "string",
    )
  );
}

// Answers are keyed by question, so a repeated key is never a second
// question: it's a copy left by concurrent builder edits. Keep the first.
export function dropRepeatedKeys(questions: Question[]): Question[] {
  const seen = new Set<string>();
  return questions.filter((q) => {
    if (seen.has(q.key)) return false;
    seen.add(q.key);
    return true;
  });
}

// Parse + validate a version's question set to the same standard "Save as
// version" enforces (≥1 question, every question labelled, reference sources
// resolved). Shared by save-version and update-version so an in-place edit is
// held to exactly the rules a fresh version is. Returns the parsed questions
// on success, or a ready-to-return error result.
export function validateVersionQuestions(
  raw: string,
  // Question key -> the staffing feature that reads it, for the form being
  // saved. A mapped question can't carry a rule.
  mapped?: ReadonlyMap<string, string>,
): { ok: true; questions: Question[] } | { error: string; status: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "Could not parse questions.", status: 400 };
  }
  if (!isQuestionArray(parsed) || parsed.length === 0)
    return { error: "Add at least one valid question.", status: 400 };
  const questions = dropRepeatedKeys(parsed);
  for (const q of questions) {
    if (q.type === "info" && !hasInfoBody(q.data.body))
      return { error: "Every text block needs some text.", status: 400 };
    if (!isLayoutOnly(q.type) && !q.data.label.trim())
      return { error: "Every question needs a label.", status: 400 };
    if (q.type === "radio" && (q.data.options ?? []).length < 2)
      return {
        error: `"${q.data.label}" needs at least two options.`,
        status: 400,
      };
    if (
      q.type === "number" &&
      [q.data.min, q.data.max].some(
        (b) => b !== undefined && !(typeof b === "number" && Number.isFinite(b)),
      )
    )
      return {
        error: `"${q.data.label}" needs numbers for its minimum and maximum.`,
        status: 400,
      };
    if (
      q.type === "number" &&
      q.data.min !== undefined &&
      q.data.max !== undefined &&
      q.data.min > q.data.max
    )
      return {
        error: `"${q.data.label}" has a minimum higher than its maximum.`,
        status: 400,
      };
    if (q.type === "reference" && !isReferenceSourceKey(q.data.referenceSource))
      return {
        error: `"${q.data.label}" is a reference question but has no valid data source.`,
        status: 400,
      };
    if (
      q.type === "reference" &&
      referenceSourceNeedsTerm(q.data.referenceSource) &&
      !q.data.referenceTermId
    )
      return {
        error: `"${q.data.label}" needs a term selected for its data source.`,
        status: 400,
      };
    if (q.data.referenceExcludedProjectIds !== undefined) {
      const ids = q.data.referenceExcludedProjectIds;
      if (
        q.type !== "reference" ||
        !referenceSourceAllowsExclusions(q.data.referenceSource) ||
        !Array.isArray(ids) ||
        normalizeExcludedIds(ids).length !== ids.length
      )
        return {
          error: `"${q.data.label}" can only leave out projects from a projects data source.`,
          status: 400,
        };
    }
    if (!prefillFits(q))
      return {
        error: `"${q.data.label}" can't fill in from that record.`,
        status: 400,
      };
  }
  const [conditionProblem] = showIfProblems(questions, mapped);
  if (conditionProblem) return { error: conditionProblem.message, status: 400 };
  return { ok: true, questions };
}

// Thrown inside the update/delete-version transaction when the lock re-check
// finds the version has been used since the editor loaded it, so the tx rolls
// back and the caller returns a 409 instead of clobbering answered content.
class VersionLockedError extends Error {}

// A version is LOCKED once its questions have been served in a real response:
// a FormSubmission, or a hiring Application/DomainApplication that pinned it at
// draft start. Locked versions are frozen — no in-place edit/delete; changes
// must append a new version. Unlocked versions (nobody has used them yet) stay
// editable, which is how an accidental "Save as version" gets corrected.
export async function isFormVersionLocked(versionId: string): Promise<boolean> {
  const [submission, pinnedApplication, pinnedChallenge] = await Promise.all([
    prisma.formSubmission.findFirst({
      where: { formVersionId: versionId },
      select: { id: true },
    }),
    prisma.application.findFirst({
      where: { applicationFormVersionId: versionId },
      select: { id: true },
    }),
    prisma.domainApplication.findFirst({
      where: { challengeFormVersionId: versionId },
      select: { id: true },
    }),
  ]);
  return Boolean(submission || pinnedApplication || pinnedChallenge);
}

// Locked state for every version of a form, in one round-trip — feeds the
// editor loader so each version card knows whether it's still editable. A
// version id present in the returned set is locked.
export async function lockedVersionIds(formId: string): Promise<Set<string>> {
  const [submitted, pinnedApps, pinnedChallenges] = await Promise.all([
    prisma.formSubmission.findMany({
      where: { formId },
      distinct: ["formVersionId"],
      select: { formVersionId: true },
    }),
    prisma.application.findMany({
      where: { applicationFormVersion: { formId } },
      distinct: ["applicationFormVersionId"],
      select: { applicationFormVersionId: true },
    }),
    prisma.domainApplication.findMany({
      where: { challengeFormVersion: { formId } },
      distinct: ["challengeFormVersionId"],
      select: { challengeFormVersionId: true },
    }),
  ]);
  const ids = new Set<string>();
  for (const s of submitted) ids.add(s.formVersionId);
  for (const a of pinnedApps) if (a.applicationFormVersionId) ids.add(a.applicationFormVersionId);
  for (const d of pinnedChallenges) if (d.challengeFormVersionId) ids.add(d.challengeFormVersionId);
  return ids;
}

export type FormVersionDetail = {
  id: string;
  versionNumber: number;
  createdAt: string;
  // Fingerprint of the version's current content — bumps on each in-place
  // edit. Carried by fillers so a mid-fill edit is caught at submit.
  updatedAt: string;
  createdByName: string;
  questions: Question[];
  description: unknown;
  submissionCount: number;
  // False while the version has never been used (no submission, no hiring pin):
  // it can be edited or deleted in place. True once used — frozen.
  locked: boolean;
};

export type FormDetail = {
  id: string;
  name: string;
  folderPageId: string | null;
  createdAt: string;
  published: boolean;
  publicToken: string | null;
  opensAt: string | null;
  closesAt: string | null;
  oneResponsePerMember: boolean;
  allowResponseEdit: boolean;
  remindBeforeClose: boolean;
  confirmationMessage: unknown;
  sendReceipt: boolean;
  notifyOnSubmission: boolean;
  listed: boolean;
  audience: "Members" | "SignedIn" | "Groups" | "Public";
  audienceGroupIds: string[];
  versions: FormVersionDetail[];
  // Editable working copy, if one exists. The editor seeds the builder from
  // this; null means start from the latest version (or blank). Never served
  // to fillers.
  draft: { questions: Question[]; description: unknown } | null;
  workspaceType: string | null;
  workspaceId: string | null;
  iconEmoji: string | null;
  responseColumns: ResultColumnEntry[];
  rankedChoiceBlocks: RankedBlock[];
};

// The full form + every version (newest last), for the dedicated editor page.
// Mirrors the shape ChallengeDetail consumes.
export async function loadFormForEdit(
  formId: string,
): Promise<FormDetail | null> {
  const [form, locked] = await Promise.all([
    prisma.form.findUnique({
      where: { id: formId },
      include: {
        page: { select: { workspaceType: true, workspaceId: true, iconEmoji: true } },
        versions: {
          orderBy: { versionNumber: "asc" },
          include: {
            createdBy: { select: { firstName: true, lastName: true } },
            _count: { select: { submissions: true } },
          },
        },
      },
    }),
    lockedVersionIds(formId),
  ]);
  if (!form) return null;
  const draftQuestions = form.draftQuestions
    ? (form.draftQuestions as unknown as Question[])
    : null;
  return {
    id: form.id,
    name: form.name,
    folderPageId: form.folderPageId,
    createdAt: form.createdAt.toISOString(),
    published: form.published,
    publicToken: form.publicToken,
    opensAt: form.opensAt?.toISOString() ?? null,
    closesAt: form.closesAt?.toISOString() ?? null,
    oneResponsePerMember: form.oneResponsePerMember,
    allowResponseEdit: form.allowResponseEdit,
    remindBeforeClose: form.remindBeforeClose,
    confirmationMessage: ensureBlocks(safeParseJsonString(form.confirmationMessage)),
    sendReceipt: form.sendReceipt,
    notifyOnSubmission: form.notifyOnSubmission,
    listed: form.listed,
    audience: form.audience,
    audienceGroupIds: form.audienceGroupIds,
    workspaceType: form.page?.workspaceType ?? null,
    workspaceId: form.page?.workspaceId ?? null,
    iconEmoji: form.page?.iconEmoji ?? null,
    responseColumns: parseResultColumns(form.responseColumns),
    rankedChoiceBlocks: parseRankedBlocks(form.rankedChoiceBlocks)?.blocks ?? [],
    versions: form.versions.map((v) => ({
      id: v.id,
      versionNumber: v.versionNumber,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
      createdByName: `${v.createdBy.firstName} ${v.createdBy.lastName}`.trim(),
      questions: normalizeQuestionBodies((v.questions as unknown as Question[]) ?? []),
      // intro holds serialized rich-text JSON: block JSON going forward,
      // ProseMirror on legacy versions — normalized on read.
      description: v.intro ? ensureBlocks(safeParseJsonString(v.intro)) : null,
      submissionCount: v._count.submissions,
      locked: locked.has(v.id),
    })),
    draft: draftQuestions
      ? {
          questions: normalizeQuestionBodies(draftQuestions),
          // draftIntro mirrors FormVersion.intro. Drafts are rewritten in
          // block format on the next save; legacy PM drafts convert on read.
          description: ensureBlocks(safeParseJsonString(form.draftIntro)),
        }
      : null,
  };
}

export const CONFIRMATION_MESSAGE_MAX = 20_000;
const SAFE_HREF = /^(https?:|mailto:)/i;

function hasUnsafeHref(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(hasUnsafeHref);
  if (node === null || typeof node !== "object") return false;
  return Object.entries(node).some(([key, value]) =>
    key === "href" && typeof value === "string"
      ? !SAFE_HREF.test(value.trim())
      : hasUnsafeHref(value),
  );
}

// Block JSON from the settings editor → the string to store. Empty content
// clears the message; anything that isn't a block array, or carries a link
// that isn't http(s)/mailto, is refused.
export function parseConfirmationMessage(
  raw: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw.trim() === "") return { ok: true, value: null };
  const parsed = safeParseJsonString(raw);
  if (!Array.isArray(parsed)) return { ok: false, error: "Invalid confirmation message." };
  if (isEmptyBlocks(parsed)) return { ok: true, value: null };
  if (hasUnsafeHref(parsed)) {
    return { ok: false, error: "Links must start with http, https or mailto." };
  }
  return { ok: true, value: JSON.stringify(parsed) };
}

export function safeParseJsonString(s: string | null | undefined): unknown {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

// Verify a Drive Page-folder exists (kind=Folder) for form placement. "" /
// undefined → null (top level / unplaced).
export const ActionSchema = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("create-form"),
    name: z.string().trim().min(1).max(120),
    folderPageId: z.string().optional(),
    workspaceType: z.enum(["Lab", "Core", "Project", "Member", "EducationOffering"]).optional(),
    workspaceId: z.string().min(1).optional(),
  }),
  z.object({
    intent: z.literal("rename-form"),
    id: z.string().min(1),
    name: z.string().trim().min(1).max(120),
  }),
  z.object({
    intent: z.literal("set-form-icon"),
    id: z.string().min(1),
    iconEmoji: z.string().trim().max(64),
  }),
  z.object({ intent: z.literal("delete-form"), id: z.string().min(1) }),
  z.object({ intent: z.literal("duplicate-form"), id: z.string().min(1) }),
  z.object({
    // "Save" — persist the editable working copy. Lenient: a draft may hold a
    // work-in-progress question set, so it isn't held to save-version's rules.
    intent: z.literal("save-draft"),
    id: z.string().min(1),
    questions: z.string(), // JSON-encoded Question[]
    description: z.string().optional(), // JSON-encoded ProseMirror doc
  }),
  z.object({ intent: z.literal("discard-draft"), id: z.string().min(1) }),
  z.object({
    intent: z.literal("open-version"),
    id: z.string().min(1),
    versionId: z.string().min(1),
  }),
  z.object({
    // "Publish" — freeze the working copy into a new version and publish the
    // form in one step (publishing is skipped for managed forms, whose
    // feature serves the latest version itself).
    intent: z.literal("save-version"),
    id: z.string().min(1),
    questions: z.string(), // JSON-encoded Question[]
    description: z.string().optional(), // JSON-encoded ProseMirror doc
    publish: z.literal("true").optional(),
  }),
  z.object({
    // Edit a not-yet-used version in place (same content rules as
    // save-version). Rejected 409 once the version is locked — see
    // isFormVersionLocked. No new version row, versionNumber unchanged.
    intent: z.literal("update-version"),
    id: z.string().min(1),
    versionId: z.string().min(1),
    questions: z.string(), // JSON-encoded Question[]
    description: z.string().optional(), // JSON-encoded ProseMirror doc
    publish: z.literal("true").optional(),
  }),
  z.object({
    // Remove a not-yet-used version (accidental-versioning cleanup). Rejected
    // 409 once locked. Deleting the only version is allowed — the form reverts
    // to a no-usable-version state, same as before its first save.
    intent: z.literal("delete-version"),
    id: z.string().min(1),
    versionId: z.string().min(1),
  }),
  z.object({ intent: z.literal("publish-form"), id: z.string().min(1) }),
  z.object({ intent: z.literal("unpublish-form"), id: z.string().min(1) }),
  z.object({
    intent: z.literal("update-form-window"),
    id: z.string().min(1),
    opensAt: z.string().optional(), // ISO timestamp; "" clears
    closesAt: z.string().optional(),
  }),
  z.object({
    intent: z.literal("update-form-settings"),
    id: z.string().min(1),
    oneResponsePerMember: z.enum(["true", "false"]).optional(),
    allowResponseEdit: z.enum(["true", "false"]).optional(),
    remindBeforeClose: z.enum(["true", "false"]).optional(),
    sendReceipt: z.enum(["true", "false"]).optional(),
    confirmationMessage: z.string().max(CONFIRMATION_MESSAGE_MAX).optional(), // block JSON; "" clears
    notifyOnSubmission: z.enum(["true", "false"]).optional(),
    listed: z.enum(["true", "false"]).optional(),
  }),
  z.object({
    intent: z.literal("set-ranked-choices"),
    id: z.string().min(1),
    blocks: z.string().max(20_000), // JSON RankedBlock[]; "[]" clears
  }),
  z.object({
    intent: z.literal("update-form-audience"),
    id: z.string().min(1),
    audience: z.enum(["Members", "SignedIn", "Groups", "Public"]),
    groupIds: z.string().optional(), // JSON-encoded string[]; Groups only
  }),
]);

// Published-flag update for save-version/update-version's `publish`. Mints the
// link token on first publish and reuses it after, like publish-form. Null
// when the form is managed — its feature owns distribution.
async function publishData(formId: string, publicToken: string | null) {
  if (managingUsage(await formUsages(formId))) return null;
  return { published: true, publicToken: publicToken ?? newPublicToken() };
}

function parseWindowBoundary(raw: string | undefined): Date | null | "invalid" {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? "invalid" : d;
}

export type FormsActionResult =
  // `formId` is set by duplicate-form so the UI can jump to the new copy.
  | { ok: true; formId?: string; resumed?: boolean }
  | { error: string; status: number };

export async function runFormsAction(
  formData: FormData,
  userId: string,
  request?: Request,
): Promise<FormsActionResult> {
  const parsed = ActionSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { error: "Invalid input", status: 400 };
  const input = parsed.data;

  // Managed forms (owned by hiring/education/staffing/partner) have their
  // distribution governed by that feature — reject any attempt to change
  // publish/schedule/audience/response settings, even via a crafted request.
  const DISTRIBUTION_INTENTS = new Set([
    "publish-form",
    "unpublish-form",
    "update-form-settings",
    "update-form-audience",
  ]);
  if (DISTRIBUTION_INTENTS.has(input.intent) && "id" in input) {
    if (managingUsage(await formUsages(input.id))) {
      return {
        error:
          "This form is managed by another feature; its distribution settings are controlled there.",
        status: 409,
      };
    }
  }

  switch (input.intent) {
    case "create-form": {
      const ownedByOne = input.workspaceType === "Project" || input.workspaceType === "EducationOffering";
      if (ownedByOne && !input.workspaceId && !input.folderPageId) return { error: "Choose where the form goes", status: 400 };
      const created = await createItem({
        kind: "Form",
        title: input.name,
        folderId: input.folderPageId || null,
        drive: input.workspaceType
          ? {
              workspaceType: input.workspaceType,
              workspaceId:
                input.workspaceType === "Lab" || input.workspaceType === "Core" ? null : input.workspaceType === "Member" ? userId : (input.workspaceId ?? null),
            }
          : input.folderPageId
            ? null
            : { workspaceType: "Lab", workspaceId: null },
        userId,
        request,
      });
      if (!created.ok) return "error" in created ? { error: created.error, status: created.status } : { error: "Couldn't create the form", status: 400 };
      return { ok: true, formId: created.id };
    }
    case "duplicate-form": {
      const source = await prisma.form.findUnique({
        where: { id: input.id },
        select: {
          name: true,
          folderPageId: true,
          draftQuestions: true,
          draftIntro: true,
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: { questions: true, intro: true },
          },
        },
      });
      if (!source) return { error: "Not found", status: 404 };

      // Seed the copy's DRAFT from the source's draft when one exists (the
      // author's newest thinking), else its latest version. The copy starts
      // unpublished/unlisted with default settings and audience — a copy must
      // never silently inherit a Public audience or live link — and belongs
      // to the duplicating user.
      const latest = source.versions[0] ?? null;
      const questions = source.draftQuestions ?? latest?.questions ?? null;
      const intro = source.draftQuestions
        ? source.draftIntro
        : (latest?.intro ?? null);

      const created = await createForm(
        {
          name: `Copy of ${source.name}`.slice(0, 120),
          folderPageId: source.folderPageId,
          createdById: userId,
          draftQuestions: questions === null ? undefined : (questions as object),
          draftIntro: intro,
        },
        { id: true },
        { request },
      );
      return { ok: true, formId: created.id };
    }
    case "rename-form": {
      const exists = await prisma.form.findUnique({
        where: { id: input.id },
        select: { id: true },
      });
      if (!exists) return { error: "Not found", status: 404 };
      await renameForm(input.id, input.name, userId, { request });
      return { ok: true };
    }
    case "set-form-icon": {
      const exists = await prisma.form.findUnique({
        where: { id: input.id },
        select: { id: true },
      });
      if (!exists) return { error: "Not found", status: 404 };
      await setFormIcon(input.id, input.iconEmoji || null, userId, { request });
      return { ok: true };
    }
    case "delete-form": {
      const exists = await prisma.form.findUnique({
        where: { id: input.id },
        select: { id: true },
      });
      if (!exists) return { error: "Not found", status: 404 };
      // Deletion cascades submissions and bindings away — refuse while any
      // live surface depends on this form (see form-usages.server.ts).
      const blockers = await formDeletionBlockers(input.id);
      if (blockers.length > 0) {
        return {
          error: `This form is in use: ${blockers.join("; ")}. Remove those bindings first.`,
          status: 409,
        };
      }
      await deleteForm(input.id, userId, { request });
      return { ok: true };
    }
    case "save-draft": {
      const exists = await prisma.form.findUnique({
        where: { id: input.id },
        select: { id: true },
      });
      if (!exists) return { error: "Not found", status: 404 };

      // The draft is a working copy — parse it but don't enforce save-version's
      // completeness rules (labels, valid reference sources, non-empty). It's
      // never served to fillers, so a half-finished draft is fine to store.
      let questions: unknown;
      try {
        questions = JSON.parse(input.questions);
      } catch {
        return { error: "Could not parse questions.", status: 400 };
      }
      if (!isQuestionArray(questions))
        return { error: "Could not parse questions.", status: 400 };

      await prisma.form.update({
        where: { id: input.id },
        data: {
          draftQuestions: dropRepeatedKeys(questions) as object,
          draftIntro: input.description?.trim() || null,
        },
      });
      return { ok: true };
    }
    case "discard-draft": {
      const exists = await prisma.form.findUnique({
        where: { id: input.id },
        select: { id: true },
      });
      if (!exists) return { error: "Not found", status: 404 };
      await prisma.form.update({
        where: { id: input.id },
        data: { draftQuestions: Prisma.DbNull, draftIntro: null },
      });
      const { clearFormDraftRoom } = await import("~/collab/write");
      await clearFormDraftRoom(input.id);
      return { ok: true };
    }
    case "open-version": {
      const version = await prisma.formVersion.findUnique({
        where: { id: input.versionId },
        select: { formId: true, questions: true, form: { select: { draftQuestions: true } } },
      });
      if (!version || version.formId !== input.id)
        return { error: "Version not found", status: 404 };
      if (version.form.draftQuestions !== null) return { ok: true, resumed: true };
      const { showInFormDraftRoom } = await import("~/forms/lib/form-draft-room.server");
      await showInFormDraftRoom(
        input.id,
        normalizeQuestionBodies((version.questions as unknown as Question[]) ?? []),
        userId,
      );
      return { ok: true };
    }
    case "save-version": {
      const exists = await prisma.form.findUnique({
        where: { id: input.id },
        select: { id: true, publicToken: true, published: true },
      });
      if (!exists) return { error: "Not found", status: 404 };
      const publish = input.publish
        ? await publishData(input.id, exists.publicToken)
        : null;

      const validated = validateVersionQuestions(
        input.questions,
        await mappedQuestionFeatures(input.id),
      );
      if (!("ok" in validated)) return validated;

      const last = await prisma.formVersion.findFirst({
        where: { formId: input.id },
        orderBy: { versionNumber: "desc" },
        select: { id: true, versionNumber: true },
      });
      // Freeze the working copy into a new fillable version and clear the
      // draft — the two happen together so the editor never shows a stale
      // draft alongside the version it just became.
      await withEvents(async (db) => {
        const created = await createFormVersion(
          {
            actorId: userId,
            request,
            data: {
              formId: input.id,
              versionNumber: (last?.versionNumber ?? 0) + 1,
              questions: validated.questions as object,
              // Reuse the intro column to store the rich-text description JSON.
              intro: input.description?.trim() || null,
              createdById: userId,
            },
          },
          db,
        );
        if (last) {
          await db.staffingCycleFormBinding.updateMany({
            where: { formId: input.id, formVersionId: last.id },
            data: { formVersionId: created.id },
          });
        }
        await db.form.update({
          where: { id: input.id },
          data: { draftQuestions: Prisma.DbNull, draftIntro: null, ...publish },
        });
        if (publish && !exists.published) {
          await recordFormPublishState(db, input.id, true, memberActor(userId), request);
        }
      });
      return { ok: true };
    }
    case "update-version": {
      const version = await prisma.formVersion.findUnique({
        where: { id: input.versionId },
        select: { id: true, formId: true, form: { select: { publicToken: true, published: true } } },
      });
      if (!version || version.formId !== input.id)
        return { error: "Version not found", status: 404 };
      const publish = input.publish
        ? await publishData(input.id, version.form.publicToken)
        : null;

      const validated = validateVersionQuestions(
        input.questions,
        await mappedQuestionFeatures(input.id),
      );
      if (!("ok" in validated)) return validated;

      // Re-check the lock inside the write so a response landing between the
      // editor load and this save can't be overwritten. The update itself is
      // conditional on still-zero submissions/pins; if the count moved, we bail
      // rather than clobber a version someone already answered.
      try {
        await withEvents(async (db) => {
          if (await isFormVersionLocked(input.versionId)) {
            throw new VersionLockedError();
          }
          await updateFormVersion(
            {
              actorId: userId,
              request,
              formId: input.id,
              versionId: input.versionId,
              data: {
                questions: validated.questions as object,
                intro: input.description?.trim() || null,
              },
            },
            db,
          );
          if (publish) {
            await db.form.update({ where: { id: input.id }, data: publish });
            if (!version.form.published) {
              await recordFormPublishState(db, input.id, true, memberActor(userId), request);
            }
          }
        });
      } catch (e) {
        if (e instanceof VersionLockedError) {
          return {
            error:
              "This version already has responses and can't be edited. Save it as a new version instead.",
            status: 409,
          };
        }
        throw e;
      }
      return { ok: true };
    }
    case "delete-version": {
      const version = await prisma.formVersion.findUnique({
        where: { id: input.versionId },
        select: { id: true, formId: true },
      });
      if (!version || version.formId !== input.id)
        return { error: "Version not found", status: 404 };

      try {
        await withEvents(async (db) => {
          if (await isFormVersionLocked(input.versionId)) {
            throw new VersionLockedError();
          }
          await deleteFormVersion({ actorId: userId, request, formId: input.id, versionId: input.versionId }, db);
        });
      } catch (e) {
        if (e instanceof VersionLockedError) {
          return {
            error:
              "This version already has responses and can't be deleted.",
            status: 409,
          };
        }
        throw e;
      }
      return { ok: true };
    }
    case "publish-form":
      return setFormPublished(input.id, true, { actor: memberActor(userId), request });
    case "unpublish-form":
      return setFormPublished(input.id, false, { actor: memberActor(userId), request });
    case "update-form-window": {
      const exists = await prisma.form.findUnique({
        where: { id: input.id },
        select: { id: true },
      });
      if (!exists) return { error: "Not found", status: 404 };
      const opensAt = parseWindowBoundary(input.opensAt);
      const closesAt = parseWindowBoundary(input.closesAt);
      if (opensAt === "invalid" || closesAt === "invalid")
        return { error: "Invalid date", status: 400 };
      if (opensAt && closesAt && closesAt <= opensAt)
        return { error: "Close must be after open.", status: 400 };
      await updateFormFields(
        input.id,
        // The reminder is anchored to the close time, so it goes with it.
        { opensAt, closesAt, ...(closesAt ? {} : { remindBeforeClose: false }) },
        userId,
        { request },
      );
      return { ok: true };
    }
    case "update-form-settings": {
      const exists = await prisma.form.findUnique({
        where: { id: input.id },
        select: { id: true, closesAt: true, oneResponsePerMember: true },
      });
      if (!exists) return { error: "Not found", status: 404 };
      if (input.remindBeforeClose === "true" && !exists.closesAt)
        return { error: "Set a close time to use this.", status: 400 };
      if (
        input.allowResponseEdit === "true" &&
        input.oneResponsePerMember === undefined &&
        !exists.oneResponsePerMember
      )
        return { error: "Turn on one response per member to use this.", status: 400 };
      const confirmation =
        input.confirmationMessage === undefined
          ? null
          : parseConfirmationMessage(input.confirmationMessage);
      if (confirmation && !confirmation.ok)
        return { error: confirmation.error, status: 400 };
      await updateFormFields(
        input.id,
        {
          ...(input.oneResponsePerMember
            ? { oneResponsePerMember: input.oneResponsePerMember === "true" }
            : {}),
          // Editing needs the one response to edit, so it can't outlive that setting.
          ...(input.oneResponsePerMember === "false"
            ? { allowResponseEdit: false }
            : input.allowResponseEdit
              ? { allowResponseEdit: input.allowResponseEdit === "true" }
              : {}),
          ...(input.remindBeforeClose
            ? { remindBeforeClose: input.remindBeforeClose === "true" }
            : {}),
          ...(input.sendReceipt ? { sendReceipt: input.sendReceipt === "true" } : {}),
          ...(confirmation?.ok ? { confirmationMessage: confirmation.value } : {}),
          ...(input.notifyOnSubmission
            ? { notifyOnSubmission: input.notifyOnSubmission === "true" }
            : {}),
          ...(input.listed ? { listed: input.listed === "true" } : {}),
        },
        userId,
        { request },
      );
      return { ok: true };
    }
    case "set-ranked-choices": {
      let raw: unknown;
      try {
        raw = { version: 1, blocks: JSON.parse(input.blocks) };
      } catch {
        return { error: "Invalid ranked choices.", status: 400 };
      }
      const parsed = parseRankedBlocks(raw);
      if (!parsed) return { error: "Invalid ranked choices.", status: 400 };
      const latest = await prisma.formVersion.findFirst({
        where: { formId: input.id },
        orderBy: { versionNumber: "desc" },
        select: { questions: true },
      });
      if (!latest) return { error: "Save a version before setting up ranked choices.", status: 400 };
      if (parsed.blocks.length > 0) {
        const problem = rankedBlocksProblem(parsed.blocks, (latest.questions as unknown as Question[]) ?? []);
        if (problem) return { error: problem, status: 400 };
      }
      await prisma.form.update({
        where: { id: input.id },
        data: { rankedChoiceBlocks: parsed.blocks.length > 0 ? (parsed as object) : Prisma.DbNull },
      });
      return { ok: true };
    }
    case "update-form-audience": {
      const page = await prisma.page.findUnique({
        where: { id: input.id, kind: "Form" },
        select: {
          id: true,
          workspaceType: true,
          workspaceId: true,
          createdById: true,
        },
      });
      if (!page) return { error: "Not found", status: 404 };

      // The audience rewrites the page's general access and its group shares,
      // which is the Share dialog's power — edit access on the questions
      // isn't enough.
      const { canManageSharing } = await import("~/lib/page-share-access.server");
      if (!(await canManageSharing(page, userId))) {
        return {
          error: "Only someone who manages this form's sharing can change its audience.",
          status: 403,
        };
      }

      let ids: string[] = [];
      if (input.audience === "Groups") {
        const parsed = safeParseJsonString(input.groupIds);
        if (
          !Array.isArray(parsed) ||
          !parsed.every((v): v is string => typeof v === "string")
        ) {
          return { error: "Invalid input", status: 400 };
        }
        ids = [...new Set(parsed)];
        if (ids.length === 0) {
          return { error: "Select at least one group.", status: 400 };
        }
        const [groups, archiveContext] = await Promise.all([
          prisma.groupDefinition.findMany({
            where: { id: { in: ids } },
            // dynamicQuery so a finished term's / archived project's auto group
            // is rejected here too, not just hidden in the picker.
            select: {
              id: true,
              archivedAt: true,
              boundTermIds: true,
              dynamicQuery: true,
            },
          }),
          loadGroupArchiveContext(),
        ]);
        const usable = new Set(
          groups.filter((g) => !isGroupArchived(g, archiveContext)).map((g) => g.id),
        );
        if (ids.some((id) => !usable.has(id))) {
          return {
            error: "One of the selected groups no longer exists or is archived.",
            status: 400,
          };
        }
      }

      // Ids are cleared for non-Groups audiences so stored state stays
      // canonical (toggling away and back means re-selecting).
      await setFormAudience(input.id, input.audience, ids, userId, { request });
      return { ok: true };
    }
  }
}
