import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { activityKey, hasLab } from "~/journeys/lib/journey";
import type { JourneyModule } from "~/journeys/lib/types";
import type { OnboardingLabSubmissionStatus } from "~/generated/prisma/client";
import { emitOfferingUpdated, emitSessionUpdated } from "~/lib/offering-events.server";
import { pruneModuleLinks } from "~/lib/session-module-links.server";

type Result = { ok: true } | { error: string; status: number };

const titleOf = (row: { draft: unknown; published: unknown }) => {
  const c = (row.published ?? row.draft) as { title?: string } | null;
  return c?.title?.trim() || "Untitled journey";
};

const modulesOf = (row: { draft: unknown; published: unknown }): JourneyModule[] => {
  const modules = ((row.published ?? row.draft) as { modules?: unknown } | null)?.modules;
  return Array.isArray(modules) ? (modules as JourneyModule[]) : [];
};

export interface OfferingJourneyModule {
  id: string;
  title: string;
}

export interface OfferingJourney {
  id: string;
  title: string;
  isPublished: boolean;
  publicized: boolean;
  domainSlug: string;
  domainName: string;
  moduleCount: number;
  modules: OfferingJourneyModule[];
}

/** The journey paired with an offering, for its manage page and hub. */
export async function getOfferingJourney(offeringId: string): Promise<OfferingJourney | null> {
  const row = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    select: {
      journey: {
        select: {
          id: true,
          draft: true,
          published: true,
          publicizedAt: true,
          domain: { select: { code: true, displayName: true } },
        },
      },
    },
  });
  const j = row?.journey;
  if (!j) return null;
  const modules = modulesOf(j);
  return {
    id: j.id,
    title: titleOf(j),
    isPublished: j.published !== null,
    publicized: j.publicizedAt !== null,
    domainSlug: j.domain.code.toLowerCase(),
    domainName: j.domain.displayName,
    moduleCount: modules.length,
    modules: modules.map((m) => ({ id: m.id, title: m.title?.trim() || "Untitled module" })),
  };
}

/** Sessions with links to modules that are no longer in the paired journey left out. */
export function withCurrentModuleLinks<S extends { journeyModuleIds: string[] }>(
  sessions: S[],
  journey: Pick<OfferingJourney, "modules"> | null,
): S[] {
  const current = new Set(journey?.modules.map((m) => m.id));
  return sessions.map((s) => ({ ...s, journeyModuleIds: s.journeyModuleIds.filter((id) => current.has(id)) }));
}

export interface PairableJourney {
  id: string;
  title: string;
  domainName: string;
  moduleCount: number;
  publishedAt: string | null;
}

/** Journeys the user can edit that no offering has paired: published ones newest first, then drafts newest first. */
export async function listPairableJourneys(userId: string, request?: Request): Promise<PairableJourney[]> {
  const core = await isCore(userId, request);
  const rows = await prisma.onboardingJourney.findMany({
    where: { offering: null, ...(core ? {} : { collaborators: { some: { userId } } }) },
    select: { id: true, draft: true, published: true, publishedAt: true, domain: { select: { displayName: true } } },
    orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    title: titleOf(r),
    domainName: r.domain.displayName,
    moduleCount: modulesOf(r).length,
    publishedAt: r.published !== null && r.publishedAt ? r.publishedAt.toISOString() : null,
  }));
}

export async function pairJourney(
  offeringId: string,
  journeyId: string,
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<Result> {
  const journey = await prisma.onboardingJourney.findUnique({
    where: { id: journeyId },
    select: { id: true, draft: true, published: true, offering: { select: { id: true } }, collaborators: { where: { userId: actorId }, select: { id: true } } },
  });
  if (!journey) return { error: "Journey not found.", status: 404 };
  if (journey.collaborators.length === 0 && !(await isCore(actorId, request))) {
    return { error: "You can only pair a journey you can edit. Duplicate it in Journeys to make your own copy.", status: 403 };
  }
  if (journey.offering && journey.offering.id !== offeringId) {
    return { error: "That journey is already paired with another offering.", status: 409 };
  }
  await withEventsTx(tx, async (db) => {
    await db.educationOffering.update({ where: { id: offeringId }, data: { journeyId } });
    await emitOfferingUpdated(db, { offeringId, fields: ["journeyId"], actorId, request });
    await pruneModuleLinks({ offeringId }, modulesOf(journey), actorId, request, db);
  });
  return { ok: true };
}

export async function unpairJourney(
  offeringId: string,
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<Result> {
  await withEventsTx(tx, async (db) => {
    await db.educationOffering.update({ where: { id: offeringId }, data: { journeyId: null } });
    await emitOfferingUpdated(db, { offeringId, fields: ["journeyId"], actorId, request });
    await pruneModuleLinks({ offeringId }, [], actorId, request, db);
  });
  return { ok: true };
}

/** Lists the paired journey under its domain in Journeys (or takes it back to offering-only). */
export async function setJourneyPublicized(
  offeringId: string,
  publicized: boolean,
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<Result> {
  const row = await prisma.educationOffering.findUnique({ where: { id: offeringId }, select: { journeyId: true } });
  if (!row?.journeyId) return { error: "This offering has no journey.", status: 400 };
  const journeyId = row.journeyId;
  await withEventsTx(tx, async (db) => {
    await db.onboardingJourney.update({
      where: { id: journeyId },
      data: { publicizedAt: publicized ? new Date() : null },
    });
    await emit(db, {
      type: "journey.publicized.changed",
      entityId: journeyId,
      actor: memberActor(actorId),
      data: { offeringId, publicized },
      request,
    });
  });
  return { ok: true };
}

/** The deduped module ids, or why they can't be linked to this offering's sessions. */
export async function checkSessionJourneyModules(
  offeringId: string,
  moduleIds: string[],
): Promise<{ ids: string[] } | { error: string; status: number }> {
  const offering = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    select: { journey: { select: { draft: true, published: true } } },
  });
  const ids = [...new Set(moduleIds)];
  if (!offering?.journey) {
    return ids.length ? { error: "Pair a journey with this offering first.", status: 400 } : { ids };
  }
  const known = new Set(modulesOf(offering.journey).map((m) => m.id));
  if (ids.some((id) => !known.has(id))) return { error: "That module isn't in this offering's journey.", status: 400 };
  return { ids };
}

export async function setSessionJourneyModules(
  offeringId: string,
  sessionId: string,
  moduleIds: string[],
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<Result> {
  const session = await prisma.educationSession.findUnique({ where: { id: sessionId }, select: { offeringId: true } });
  if (!session || session.offeringId !== offeringId) return { error: "Session not found.", status: 404 };
  const checked = await checkSessionJourneyModules(offeringId, moduleIds);
  if ("error" in checked) return checked;
  await withEventsTx(tx, async (db) => {
    await db.educationSession.update({ where: { id: sessionId }, data: { journeyModuleIds: checked.ids } });
    await emitSessionUpdated(db, { sessionId, offeringId, fields: ["journeyModuleIds"], actorId, request });
  });
  return { ok: true };
}

export interface StudentModuleActivity {
  done: boolean;
  lab: boolean;
  quiz: boolean;
  labStatus: OnboardingLabSubmissionStatus | null;
}

export interface StudentJourneyActivity {
  applicationId: string;
  name: string;
  startedAt: Date | null;
  lastActiveAt: Date | null;
  done: number;
  /** Modules in the version this student is on. */
  total: number;
  modules: Record<string, StudentModuleActivity>;
}

export interface JourneyActivity {
  modules: (OfferingJourneyModule & { hasLab: boolean; hasQuiz: boolean })[];
  students: StudentJourneyActivity[];
}

/** Each approved student's progress through the paired journey, for instructors. */
export async function getJourneyActivity(offeringId: string): Promise<JourneyActivity | null> {
  const offering = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    select: { journey: { select: { id: true, draft: true, published: true } } },
  });
  const journey = offering?.journey;
  if (!journey) return null;
  const modules = modulesOf(journey);

  const applications = await prisma.educationApplication.findMany({
    where: { offeringId, status: "Approved" },
    orderBy: { submittedAt: "asc" },
    select: { id: true, applicantUserId: true, applicant: { select: { firstName: true, lastName: true } } },
  });
  const userIds = applications.map((a) => a.applicantUserId);
  const [progress, submissions] = userIds.length
    ? await Promise.all([
        prisma.onboardingJourneyProgress.findMany({
          where: { journeyId: journey.id, userId: { in: userIds } },
          select: { userId: true, completed: true, createdAt: true, updatedAt: true, version: { select: { content: true } } },
        }),
        prisma.onboardingLabSubmission.findMany({
          where: { journeyId: journey.id, userId: { in: userIds } },
          select: { userId: true, moduleId: true, status: true, updatedAt: true },
        }),
      ])
    : [[], []];

  const progressByUser = new Map(progress.map((p) => [p.userId, p]));
  const labsByUser = new Map<string, Map<string, { status: OnboardingLabSubmissionStatus; updatedAt: Date }>>();
  for (const s of submissions) {
    const row = labsByUser.get(s.userId) ?? new Map();
    row.set(s.moduleId, { status: s.status, updatedAt: s.updatedAt });
    labsByUser.set(s.userId, row);
  }

  return {
    modules: modules.map((m) => ({
      id: m.id,
      title: m.title?.trim() || "Untitled module",
      hasLab: hasLab(m),
      hasQuiz: Boolean(m.quiz),
    })),
    students: applications.map((a) => {
      const p = progressByUser.get(a.applicantUserId);
      const labs = labsByUser.get(a.applicantUserId) ?? new Map();
      const completed = new Set(p?.completed ?? []);
      const own = p?.version ? modulesOf({ draft: null, published: p.version.content }) : modules;
      const lastLab = [...labs.values()].reduce<Date | null>(
        (max, l) => (!max || l.updatedAt > max ? l.updatedAt : max),
        null,
      );
      const lastActiveAt = [p?.updatedAt ?? null, lastLab].reduce<Date | null>(
        (max, d) => (d && (!max || d > max) ? d : max),
        null,
      );
      return {
        applicationId: a.id,
        name: `${a.applicant.firstName} ${a.applicant.lastName}`.trim(),
        startedAt: p?.createdAt ?? null,
        lastActiveAt,
        done: own.filter((m) => completed.has(m.id)).length,
        total: own.length,
        modules: Object.fromEntries(
          modules.map((m) => [
            m.id,
            {
              done: completed.has(m.id),
              lab: completed.has(activityKey(m.id, "lab")),
              quiz: completed.has(activityKey(m.id, "quiz")),
              labStatus: labs.get(m.id)?.status ?? null,
            },
          ]),
        ),
      };
    }),
  };
}
