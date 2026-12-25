// Learner work on whiteboard and document labs, and mentor review of it.
// Mentors are the journey's owners and editors (and Core), never the learner.

import type { OnboardingLabSubmissionStatus } from "~/generated/prisma/enums";
import { prisma, Prisma } from "~/lib/db.server";
import { afterCommit, emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { fullName } from "~/lib/display";
import { notify } from "~/lib/notify.server";
import { decodeCursor, keysetAfter, keysetPage } from "~/lib/pagination";
import { resolvePhotoUrl } from "~/lib/photo";
import { getModule, journeyTitle, moduleTitle } from "./journey";
import { roleOn, toDomain, type JourneyResult, type JourneyViewer } from "./journeys.server";
import { modulePath } from "./paths";
import { evaluateCriteria, needsMentor, readyForReview } from "./studio";
import type { StudioLab, StudioWork, SubmissionStatus } from "./studio-types";
import type { JourneyContent } from "./types";

const fail = (status: number, error: string) => ({ ok: false as const, status, error });

const STATUS_FROM_DB: Record<OnboardingLabSubmissionStatus, SubmissionStatus> = {
  InProgress: "in-progress",
  Submitted: "submitted",
  Approved: "approved",
  ChangesRequested: "changes-requested",
};

export interface LabSubmission {
  id: string;
  status: SubmissionStatus;
  work: StudioWork;
  selfChecks: Record<string, boolean>;
  mentorChecks: Record<string, boolean>;
  mentorNote: string | null;
  reviewerName: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
}

const SUBMISSION_SELECT = {
  id: true,
  status: true,
  work: true,
  selfChecks: true,
  mentorChecks: true,
  mentorNote: true,
  submittedAt: true,
  reviewedAt: true,
  reviewer: { select: { firstName: true, lastName: true } },
} as const;

type SubmissionRow = Prisma.OnboardingLabSubmissionGetPayload<{ select: typeof SUBMISSION_SELECT }>;

const checks = (json: Prisma.JsonValue) => (json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, boolean>) : {});
const asJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

function toSubmission(row: SubmissionRow): LabSubmission {
  return {
    id: row.id,
    status: STATUS_FROM_DB[row.status],
    work: row.work as unknown as StudioWork,
    selfChecks: checks(row.selfChecks),
    mentorChecks: checks(row.mentorChecks),
    mentorNote: row.mentorNote,
    reviewerName: row.reviewer ? fullName(row.reviewer) : null,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  };
}

const key = (viewer: JourneyViewer, journeyId: string, moduleId: string) => ({
  journeyId_moduleId_userId: { journeyId, moduleId, userId: viewer.id },
});

export async function loadMySubmission(viewer: JourneyViewer, journeyId: string, moduleId: string): Promise<LabSubmission | null> {
  const row = await prisma.onboardingLabSubmission.findUnique({ where: key(viewer, journeyId, moduleId), select: SUBMISSION_SELECT });
  return row ? toSubmission(row) : null;
}

/** The published studio lab for a module, with what notifications need to describe it. */
async function publishedStudio(journeyId: string, moduleId: string, forUserId?: string) {
  const row = await prisma.onboardingJourney.findUnique({
    where: { id: journeyId },
    select: {
      published: true,
      domain: { select: { code: true, displayName: true } },
      collaborators: { select: { userId: true, role: true } },
      // A learner pinned to a snapshot keeps working against it.
      progress: { where: { userId: forUserId ?? "" }, select: { version: { select: { content: true } } } },
    },
  });
  if (!row) return null;
  const effective = row.progress?.[0]?.version?.content ?? row.published;
  if (!effective) return null;
  const journey = effective as unknown as JourneyContent;
  const mod = getModule(journey, moduleId);
  if (!mod?.studio) return null;
  return { journey, mod, studio: mod.studio, domain: toDomain(row.domain), collaborators: row.collaborators };
}

const LOCKED: OnboardingLabSubmissionStatus[] = ["Submitted", "Approved"];

/** Saves the learner's board or document and self-checks. Locked while a mentor reviews it or once approved. */
export async function saveMyWork(
  viewer: JourneyViewer,
  journeyId: string,
  moduleId: string,
  patch: { work?: StudioWork; selfChecks?: Record<string, boolean> },
): Promise<JourneyResult<{ submission: LabSubmission }>> {
  if (!(await publishedStudio(journeyId, moduleId, viewer.id))) return fail(404, "Lab not found.");
  const existing = await prisma.onboardingLabSubmission.findUnique({ where: key(viewer, journeyId, moduleId), select: { status: true } });
  if (existing && LOCKED.includes(existing.status)) return fail(409, "This work is locked while it's reviewed.");
  const data = {
    ...(patch.work ? { work: asJson(patch.work) } : {}),
    ...(patch.selfChecks ? { selfChecks: asJson(patch.selfChecks) } : {}),
  };
  const row = await prisma.onboardingLabSubmission.upsert({
    where: key(viewer, journeyId, moduleId),
    create: { journeyId, moduleId, userId: viewer.id, work: asJson(patch.work ?? {}), selfChecks: asJson(patch.selfChecks ?? {}) },
    update: data,
    select: SUBMISSION_SELECT,
  });
  return { ok: true, submission: toSubmission(row) };
}

export async function resetMyWork(viewer: JourneyViewer, journeyId: string, moduleId: string): Promise<JourneyResult> {
  const existing = await prisma.onboardingLabSubmission.findUnique({ where: key(viewer, journeyId, moduleId), select: { status: true } });
  if (existing && LOCKED.includes(existing.status)) return fail(409, "This work is locked while it's reviewed.");
  await prisma.onboardingLabSubmission.deleteMany({ where: { journeyId, moduleId, userId: viewer.id } });
  return { ok: true };
}

/** Sends the work to the journey's mentors. The server re-runs the checks, so a learner can't skip them. */
export async function submitMyWork(
  viewer: JourneyViewer,
  journeyId: string,
  moduleId: string,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult> {
  const lab = await publishedStudio(journeyId, moduleId, viewer.id);
  if (!lab) return fail(404, "Lab not found.");
  if (!needsMentor(lab.studio)) return fail(400, "This lab doesn't need a review.");
  const row = await prisma.onboardingLabSubmission.findUnique({ where: key(viewer, journeyId, moduleId), select: SUBMISSION_SELECT });
  if (!row) return fail(400, "Start the lab before submitting it.");
  if (LOCKED.includes(row.status)) return fail(409, "This work has already been sent for review.");
  const mine = toSubmission(row);
  if (!readyForReview(evaluateCriteria(lab.studio, mine.work, mine.selfChecks, {}, "in-progress"))) {
    return fail(400, "Finish the automatic checks and self-checks first.");
  }
  const learner = await prisma.user.findUnique({ where: { id: viewer.id }, select: { firstName: true, lastName: true } });
  const mentors = lab.collaborators.map((c) => c.userId).filter((id) => id !== viewer.id);
  await withEventsTx(tx, async (db) => {
    await db.onboardingLabSubmission.update({
      where: { id: row.id },
      data: { status: "Submitted", submittedAt: new Date(), reviewerId: null, reviewedAt: null },
    });
    await emit(db, {
      type: "journey.lab.submitted",
      entityId: row.id,
      actor: memberActor(viewer.id),
      data: { journeyId, moduleId },
      request,
    });
    afterCommit(() => {
      if (!mentors.length) return;
      void notify({
        eventType: "journey.lab_submitted",
        createdByUserId: viewer.id,
        message: {
          vars: { personName: learner ? fullName(learner) : "A learner", itemDetail: `${lab.studio.title} · ${journeyTitle(lab.journey)}` },
          link: `/journeys/reviews?submission=${row.id}`,
        },
        recipients: mentors.map((userId) => ({ userId })),
      }).catch((err) => console.error(`lab submission ${row.id}: notify failed`, err));
    });
  });
  return { ok: true };
}

/** True once a mentor approved this learner's work, or the lab never needed a review. */
export async function labApproved(userId: string, journeyId: string, moduleId: string, studio: StudioLab): Promise<boolean> {
  if (!needsMentor(studio)) return true;
  const row = await prisma.onboardingLabSubmission.findUnique({
    where: { journeyId_moduleId_userId: { journeyId, moduleId, userId } },
    select: { status: true },
  });
  return row?.status === "Approved";
}

// ─── Reviews ─────────────────────────────────────────────────────────────────

export interface ReviewEntry {
  submission: LabSubmission;
  studio: StudioLab;
  learner: { id: string; name: string; photoUrl: string | null };
  moduleTitle: string;
  journeyTitle: string;
  labHref: string;
}

export const REVIEWED_PAGE_SIZE = 30;

export type ReviewStatusFilter = "waiting" | "reviewed";

function reviewWhere(viewer: JourneyViewer, status?: ReviewStatusFilter): Prisma.OnboardingLabSubmissionWhereInput {
  return {
    status: status === "waiting" ? "Submitted" : status === "reviewed" ? { in: ["Approved", "ChangesRequested"] } : { not: "InProgress" },
    userId: { not: viewer.id },
    journey: viewer.isCore ? {} : { collaborators: { some: { userId: viewer.id } } },
  };
}

const REVIEW_SELECT = {
  ...SUBMISSION_SELECT,
  updatedAt: true,
  moduleId: true,
  journeyId: true,
  user: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
  journey: { select: { published: true, domain: { select: { code: true, displayName: true } } } },
} as const;

type ReviewRow = Prisma.OnboardingLabSubmissionGetPayload<{ select: typeof REVIEW_SELECT }>;

type Submitter = { journeyId: string; userId: string };
const submitterKey = (s: Submitter) => `${s.journeyId}:${s.userId}`;

/** The version each learner is on, for those kept on an older one than what is live. */
async function pinnedContent(rows: Submitter[]): Promise<Map<string, JourneyContent>> {
  if (rows.length === 0) return new Map();
  const pins = await prisma.onboardingJourneyProgress.findMany({
    where: {
      journeyId: { in: [...new Set(rows.map((r) => r.journeyId))] },
      userId: { in: [...new Set(rows.map((r) => r.userId))] },
      versionId: { not: null },
    },
    select: { journeyId: true, userId: true, versionId: true },
  });
  const versions = await prisma.onboardingJourneyVersion.findMany({
    where: { id: { in: [...new Set(pins.map((p) => p.versionId!))] } },
    select: { id: true, content: true },
  });
  const byId = new Map(versions.map((v) => [v.id, v.content as unknown as JourneyContent]));
  return new Map(pins.flatMap((p) => (byId.has(p.versionId!) ? [[submitterKey(p), byId.get(p.versionId!)!] as const] : [])));
}

async function toReviewEntry(row: ReviewRow, pinned: Map<string, JourneyContent>): Promise<ReviewEntry | null> {
  const journey = pinned.get(submitterKey({ journeyId: row.journeyId, userId: row.user.id })) ?? (row.journey.published as unknown as JourneyContent | null);
  const mod = journey ? getModule(journey, row.moduleId) : undefined;
  if (!journey || !mod?.studio) return null;
  return {
    submission: toSubmission(row),
    studio: mod.studio,
    learner: { id: row.user.id, name: fullName(row.user), photoUrl: await resolvePhotoUrl(row.user.photoUrl) },
    moduleTitle: moduleTitle(mod),
    journeyTitle: journeyTitle(journey),
    labHref: `${modulePath(toDomain(row.journey.domain).slug, row.journeyId, row.moduleId)}?view=lab`,
  };
}

async function toEntries(rows: ReviewRow[]): Promise<ReviewEntry[]> {
  const entries: ReviewEntry[] = [];
  const pinned = await pinnedContent(rows.map((r) => ({ journeyId: r.journeyId, userId: r.user.id })));
  for (const row of rows) {
    const entry = await toReviewEntry(row, pinned);
    if (entry) entries.push(entry);
  }
  return entries;
}

/** Ids of every reviewable submission, newest first, without loading their work. Rows whose module no longer has a lab in the learner's version are left out. */
export async function listReviewIds(viewer: JourneyViewer, status?: ReviewStatusFilter): Promise<string[]> {
  const rows = await prisma.onboardingLabSubmission.findMany({
    where: reviewWhere(viewer, status),
    select: { id: true, moduleId: true, journeyId: true, userId: true },
    orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
  });
  const journeyIds = [...new Set(rows.map((r) => r.journeyId))];
  const journeys = await prisma.onboardingJourney.findMany({ where: { id: { in: journeyIds } }, select: { id: true, published: true } });
  const published = new Map(journeys.map((j) => [j.id, j.published as unknown as JourneyContent | null]));
  const pinned = await pinnedContent(rows);
  return rows
    .filter((r) => {
      const journey = pinned.get(submitterKey(r)) ?? published.get(r.journeyId);
      return journey && getModule(journey, r.moduleId)?.studio;
    })
    .map((r) => r.id);
}

/** Full entries for the given submission ids, in the order given. Ids the viewer can't review or that lost their lab are left out. */
export async function loadReviewEntries(viewer: JourneyViewer, ids: string[]): Promise<ReviewEntry[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.onboardingLabSubmission.findMany({
    where: { AND: [reviewWhere(viewer), { id: { in: ids } }] },
    select: REVIEW_SELECT,
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return toEntries(ids.flatMap((id) => byId.get(id) ?? []));
}

/** Every submission still waiting on a mentor, newest first. The queue drains, so it is never capped. */
export async function listWaitingReviews(viewer: JourneyViewer): Promise<ReviewEntry[]> {
  const rows = await prisma.onboardingLabSubmission.findMany({
    where: reviewWhere(viewer, "waiting"),
    select: REVIEW_SELECT,
    orderBy: [{ submittedAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
  });
  return toEntries(rows);
}

// Reviewed work pages on updatedAt, not submittedAt or reviewedAt: both are
// nullable in the schema, while updatedAt is always set and is stamped when the
// review is saved.
export async function listReviewedPage(
  viewer: JourneyViewer,
  cursorRaw: string | null,
): Promise<{ items: ReviewEntry[]; nextCursor: string | null }> {
  const rows = await prisma.onboardingLabSubmission.findMany({
    where: { AND: [reviewWhere(viewer, "reviewed"), keysetAfter("updatedAt", decodeCursor(cursorRaw))] },
    select: REVIEW_SELECT,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: REVIEWED_PAGE_SIZE + 1,
  });
  const page = keysetPage(rows, REVIEWED_PAGE_SIZE, (r) => ({ at: r.updatedAt.toISOString(), id: r.id }));
  return { items: await toEntries(page.items), nextCursor: page.nextCursor };
}

/** One submission the viewer may review, in any state but in-progress. */
export async function loadReviewEntry(viewer: JourneyViewer, submissionId: string): Promise<ReviewEntry | null> {
  const row = await prisma.onboardingLabSubmission.findFirst({
    where: { AND: [reviewWhere(viewer), { id: submissionId }] },
    select: REVIEW_SELECT,
  });
  return row ? (await toEntries([row]))[0] ?? null : null;
}

export async function countReviews(viewer: JourneyViewer): Promise<{ waiting: number; reviewed: number }> {
  const [waiting, reviewed] = await Promise.all([
    prisma.onboardingLabSubmission.count({ where: reviewWhere(viewer, "waiting") }),
    prisma.onboardingLabSubmission.count({ where: reviewWhere(viewer, "reviewed") }),
  ]);
  return { waiting, reviewed };
}

/** Whether the viewer mentors anything: Core, or an owner or editor of some journey. */
export async function isJourneyMentor(viewer: JourneyViewer): Promise<boolean> {
  if (viewer.isCore) return true;
  return (await prisma.onboardingJourneyCollaborator.count({ where: { userId: viewer.id } })) > 0;
}

export async function countWaitingReviews(viewer: JourneyViewer): Promise<number> {
  return prisma.onboardingLabSubmission.count({
    where: {
      status: "Submitted",
      userId: { not: viewer.id },
      journey: viewer.isCore ? {} : { collaborators: { some: { userId: viewer.id } } },
    },
  });
}

export async function reviewSubmission(
  viewer: JourneyViewer,
  submissionId: string,
  review: { mentorChecks: Record<string, boolean>; note: string; decision: "approved" | "changes-requested" },
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult> {
  const row = await prisma.onboardingLabSubmission.findUnique({
    where: { id: submissionId },
    select: {
      status: true,
      userId: true,
      journeyId: true,
      moduleId: true,
      journey: { select: { collaborators: { select: { userId: true, role: true } } } },
    },
  });
  if (!row || !roleOn(viewer, row.journey.collaborators) || row.userId === viewer.id) return fail(404, "Submission not found.");
  if (row.status !== "Submitted") return fail(409, "This work has already been reviewed.");
  const lab = await publishedStudio(row.journeyId, row.moduleId, row.userId);
  if (!lab) return fail(404, "Lab not found.");
  const note = review.note.trim();
  const mentorIds = lab.studio.criteria.filter((c) => c.mode === "mentor").map((c) => c.id);
  const mentorChecks = Object.fromEntries(mentorIds.map((id) => [id, Boolean(review.mentorChecks[id])]));
  if (review.decision === "approved" && !mentorIds.every((id) => mentorChecks[id])) return fail(400, "Tick every review item to approve.");
  if (review.decision === "changes-requested" && !note) return fail(400, "Say what to change in the feedback.");

  const reviewer = await prisma.user.findUnique({ where: { id: viewer.id }, select: { firstName: true, lastName: true } });
  await withEventsTx(tx, async (db) => {
    await db.onboardingLabSubmission.update({
      where: { id: submissionId },
      data: {
        status: review.decision === "approved" ? "Approved" : "ChangesRequested",
        mentorChecks: asJson(mentorChecks),
        mentorNote: note || null,
        reviewerId: viewer.id,
        reviewedAt: new Date(),
      },
    });
    await emit(db, {
      type: "journey.lab.reviewed",
      entityId: submissionId,
      actor: memberActor(viewer.id),
      data: { journeyId: row.journeyId, moduleId: row.moduleId, learnerId: row.userId, decision: review.decision },
      request,
    });
    afterCommit(() => {
      void notify({
        eventType: "journey.lab_reviewed",
        createdByUserId: viewer.id,
        message: {
          copyKey: review.decision === "approved" ? "journey.lab_approved" : "journey.lab_changes",
          vars: { personName: reviewer ? fullName(reviewer) : "A mentor", itemDetail: note || lab.studio.title },
          link: `${modulePath(lab.domain.slug, row.journeyId, row.moduleId)}?view=lab`,
        },
        recipients: [{ userId: row.userId }],
      }).catch((err) => console.error(`lab submission ${submissionId}: notify failed`, err));
    });
  });
  return { ok: true };
}
