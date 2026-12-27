import type { OnboardingJourneyRole } from "~/generated/prisma/enums";
import { prisma, Prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { copyJourneyDecks, withLiveDecks } from "./journey-decks.server";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { getUserRoles, isInstructor, leadDomainIds } from "~/lib/roles";
import { isOfferingInstructor } from "~/lib/offering-manager.server";
import { fullName, primaryEmail } from "~/lib/display";
import { resolvePhotoUrl } from "~/lib/photo";
import { pruneJourneyModuleLinks } from "~/lib/session-module-links.server";
import { ACTIVE_LAB_MEMBER_WHERE, MEMBER_LIST_ORDER_BY } from "~/lib/prisma-shapes";
import { createJourneyContent } from "./journey-edit";
import { activityKey, getModule, getModuleStatus, hasLab, progressKeys, sameContent } from "./journey";
import { labApproved } from "./studio.server";
import { describeChanges } from "./journey-diff";
import { mergeJourney, type MergeConflict } from "./journey-merge";
import { validateJourney } from "./journey-validation";
import { parseJourneyContent } from "./content-schema";
import type { Journey, JourneyContent, JourneyDomain, JourneyRole } from "./types";

export interface JourneyViewer {
  id: string;
  isCore: boolean;
  isInstructor: boolean;
  leadDomainIds: string[];
}

export type JourneyResult<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; status: number; error: string };

const fail = (status: number, error: string) => ({ ok: false as const, status, error });

export async function requireJourneyViewer(request: Request): Promise<JourneyViewer> {
  const { userId } = await requireLabViewer(request);
  const viewer = await resolveJourneyViewer(userId, request);
  if (!viewer) throw new Response("Not found", { status: 404 });
  return viewer;
}

/** The viewer for a signed-in user, or null when they aren't a lab member. */
export async function resolveJourneyViewer(userId: string, request?: Request): Promise<JourneyViewer | null> {
  const roles = await getUserRoles(userId, request);
  if (!roles.isLabMember) return null;
  const leads = roles.isDomainLead ? await leadDomainIds(userId, request) : [];
  return { id: userId, isCore: roles.isCore, isInstructor: roles.isInstructor, leadDomainIds: leads };
}

export function canCreateIn(viewer: JourneyViewer, domainId: string): boolean {
  return viewer.isCore || viewer.isInstructor || viewer.leadDomainIds.includes(domainId);
}

const ROLE_FROM_DB: Record<OnboardingJourneyRole, JourneyRole> = { Owner: "owner", Editor: "editor" };
const ROLE_TO_DB: Record<JourneyRole, OnboardingJourneyRole> = { owner: "Owner", editor: "Editor" };

/** A collaborator's role, or owner for Core (who manage every journey), or null. */
export function roleOn(viewer: JourneyViewer, collaborators: { userId: string; role: OnboardingJourneyRole }[]): JourneyRole | null {
  const mine = collaborators.find((c) => c.userId === viewer.id);
  if (mine) return ROLE_FROM_DB[mine.role];
  return viewer.isCore ? "owner" : null;
}

export function toDomain(d: { code: string; displayName: string }): JourneyDomain {
  return { slug: d.code.toLowerCase(), name: d.displayName };
}

const content = (json: Prisma.JsonValue): JourneyContent => json as unknown as JourneyContent;
// Through JSON so optional fields left undefined drop out; Prisma rejects undefined inside Json.
const asJson = (c: JourneyContent) => JSON.parse(JSON.stringify(c)) as Prisma.InputJsonValue;
const version = (d: Date) => d.toISOString();

const DOMAIN_SELECT = { id: true, code: true, displayName: true } as const;

async function journeyDomains() {
  return prisma.domain.findMany({
    where: { active: true, isSystem: false },
    select: DOMAIN_SELECT,
    orderBy: { displayName: "asc" },
  });
}

/** The viewer's own domains, most recent staffing first. */
async function viewerDomainIds(userId: string): Promise<string[]> {
  const [assignments, eligibilities] = await Promise.all([
    prisma.projectAssignment.findMany({
      where: { userId },
      select: { domainId: true },
      orderBy: { term: { sortKey: "desc" } },
    }),
    prisma.domainEligibility.findMany({ where: { userId }, select: { domainId: true } }),
  ]);
  return [...new Set([...assignments, ...eligibilities].map((r) => r.domainId))];
}

/** A journey paired to an offering stays out of domain listings until an instructor publicizes it. */
const notOfferingScoped: Prisma.OnboardingJourneyWhereInput = {
  OR: [{ offering: null }, { publicizedAt: { not: null } }],
};

/** Journeys a viewer may see at all: published ones, drafts they can edit, and unpublished journeys they're pinned to an old version of. */
function visibleJourneyWhere(viewer: JourneyViewer): Prisma.OnboardingJourneyWhereInput {
  if (viewer.isCore) return {};
  return {
    OR: [
      { AND: [{ published: { not: Prisma.DbNull } }, notOfferingScoped] },
      { collaborators: { some: { userId: viewer.id } } },
      { AND: [{ progress: { some: { userId: viewer.id, versionId: { not: null } } } }, notOfferingScoped] },
    ],
  };
}

export async function loadJourneyTabs(viewer: JourneyViewer) {
  const [domains, withJourneys, mine] = await Promise.all([
    journeyDomains(),
    prisma.onboardingJourney.findMany({
      where: visibleJourneyWhere(viewer),
      select: { domainId: true },
      distinct: ["domainId"],
    }),
    viewerDomainIds(viewer.id),
  ]);
  const shown = new Set([...withJourneys.map((j) => j.domainId), ...mine]);
  const tabs = domains.filter((d) => shown.has(d.id) || canCreateIn(viewer, d.id));
  const own = mine.map((id) => tabs.find((d) => d.id === id)).find(Boolean);
  const fallback = tabs.find((d) => withJourneys.some((j) => j.domainId === d.id)) ?? tabs[0];
  return { tabs, defaultDomain: own ?? fallback ?? null };
}

export async function findDomain(slug: string) {
  return prisma.domain.findFirst({
    where: { code: { equals: slug, mode: "insensitive" }, active: true, isSystem: false },
    select: DOMAIN_SELECT,
  });
}

export interface JourneyCreator {
  name: string;
  photoUrl: string | null;
}

export interface JourneySummary {
  journey: Journey;
  role: JourneyRole | null;
  isPublished: boolean;
  /** Who started the journey, or null once their account is gone. */
  creator: JourneyCreator | null;
}

const CREATOR_FIELDS = { select: { firstName: true, lastName: true, photoUrl: true } } as const;
const CREATOR_SELECT = { createdBy: CREATOR_FIELDS } as const;
const creatorName = (row: { createdBy: { firstName: string | null; lastName: string | null } | null }) =>
  row.createdBy ? fullName(row.createdBy) || null : null;
async function creatorOf(row: {
  createdBy: { firstName: string | null; lastName: string | null; photoUrl: string | null } | null;
}): Promise<JourneyCreator | null> {
  const name = creatorName(row);
  return name && row.createdBy ? { name, photoUrl: await resolvePhotoUrl(row.createdBy.photoUrl) } : null;
}

export async function loadDomainJourneys(viewer: JourneyViewer, domainId: string) {
  const rows = await prisma.onboardingJourney.findMany({
    where: { AND: [{ domainId }, visibleJourneyWhere(viewer)] },
    select: {
      id: true,
      draft: true,
      published: true,
      collaborators: { select: { userId: true, role: true } },
      progress: { where: { userId: viewer.id }, select: { completed: true, version: { select: { content: true } } } },
      ...CREATOR_SELECT,
    },
    orderBy: { createdAt: "asc" },
  });

  const published: JourneySummary[] = [];
  const drafts: JourneySummary[] = [];
  const progress: Record<string, { completed: string[] }> = {};
  for (const row of rows) {
    const role = roleOn(viewer, row.collaborators);
    const mine = row.progress[0];
    // A learner pinned to a snapshot keeps seeing it until they switch.
    const pinned = mine?.version?.content;
    if (row.published || (pinned && !role)) {
      const shown = content((pinned ?? row.published) as Prisma.JsonValue);
      published.push({ journey: { id: row.id, ...shown }, role, isPublished: row.published !== null, creator: await creatorOf(row) });
      if (mine) progress[row.id] = { completed: mine.completed };
    } else if (role) {
      drafts.push({ journey: { id: row.id, ...content(row.draft) }, role, isPublished: false, creator: await creatorOf(row) });
    }
  }
  return { published, drafts, progress };
}

export interface MyJourney {
  id: string;
  title: string;
  domain: JourneyDomain;
  role: JourneyRole;
  isPublished: boolean;
}

export async function loadMyJourneys(viewer: JourneyViewer): Promise<MyJourney[]> {
  const rows = await prisma.onboardingJourney.findMany({
    where: { collaborators: { some: { userId: viewer.id } } },
    select: {
      id: true,
      draft: true,
      published: true,
      domain: { select: { code: true, displayName: true } },
      collaborators: { where: { userId: viewer.id }, select: { role: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    title: content(row.draft).title,
    domain: toDomain(row.domain),
    role: ROLE_FROM_DB[row.collaborators[0].role],
    isPublished: row.published !== null,
  }));
}

/** Every journey the viewer can see, across domains: published ones plus drafts they can edit. */
export async function listViewerJourneys(viewer: JourneyViewer, filter: { id?: string; domainId?: string } = {}) {
  const rows = await prisma.onboardingJourney.findMany({
    where: { AND: [filter, visibleJourneyWhere(viewer)] },
    select: {
      id: true,
      draft: true,
      published: true,
      updatedAt: true,
      domain: { select: { code: true, displayName: true } },
      collaborators: { select: { userId: true, role: true } },
      progress: { where: { userId: viewer.id }, select: { completed: true, version: { select: { content: true } } } },
    },
    orderBy: [{ domain: { displayName: "asc" } }, { createdAt: "asc" }],
  });
  return rows
    .map((row) => {
      const role = roleOn(viewer, row.collaborators);
      const published = row.published ? content(row.published) : null;
      const draft = content(row.draft);
      return {
        id: row.id,
        domain: toDomain(row.domain),
        role,
        published,
        draft: role ? draft : null,
        version: role ? version(row.updatedAt) : null,
        completed: row.progress[0]?.completed ?? null,
        /** The older version the viewer is still on, if any. */
        pinned: row.progress[0]?.version ? content(row.progress[0].version.content) : null,
      };
    })
    .filter((j) => j.published || j.role);
}

/** One journey for MCP readers: the draft for editors, the live version for everyone. */
export async function loadJourneyById(viewer: JourneyViewer, journeyId: string) {
  return (await listViewerJourneys(viewer, { id: journeyId }))[0] ?? null;
}

/** Instructors and approved enrollees of the paired offering may use its journey. */
async function canUsePairedJourney(userId: string, offeringId: string): Promise<boolean> {
  const [instructor, enrolled] = await Promise.all([
    isOfferingInstructor(userId, offeringId),
    prisma.educationApplication.count({ where: { offeringId, applicantUserId: userId, status: "Approved" } }),
  ]);
  return instructor || enrolled > 0;
}

/**
 * A published journey as a learner sees it, with their progress. A learner
 * pinned to a snapshot (the journey changed after they started) keeps that
 * snapshot, with `updateAvailable` offering the live version when one exists
 * and differs.
 */
export async function loadLearnerJourney(viewer: JourneyViewer, domainId: string, journeyId: string) {
  const row = await prisma.onboardingJourney.findFirst({
    where: { id: journeyId, domainId },
    select: {
      id: true,
      published: true,
      publicizedAt: true,
      offering: { select: { id: true } },
      collaborators: { select: { userId: true, role: true } },
      progress: { where: { userId: viewer.id }, select: { completed: true, version: { select: { content: true } } } },
      ...CREATOR_SELECT,
    },
  });
  if (!row) return null;
  const role = roleOn(viewer, row.collaborators);
  const pinned = row.progress[0]?.version?.content ?? null;
  const live = row.published ? content(row.published) : null;
  const effective = (pinned ? content(pinned as Prisma.JsonValue) : null) ?? live;
  if (!effective) return null;
  if (row.offering && !row.publicizedAt && !role && !(await canUsePairedJourney(viewer.id, row.offering.id))) return null;
  return {
    journey: { id: row.id, ...effective } as Journey,
    creator: await creatorOf(row),
    role,
    started: row.progress.length > 0,
    completed: row.progress[0]?.completed ?? [],
    preview: false,
    isLive: live !== null,
    updateAvailable: Boolean(pinned && live && !sameContent(pinned, row.published)),
  };
}

/** The saved draft as a learner would see it, for its editors only. Progress starts empty and is never stored. */
export async function loadPreviewJourney(viewer: JourneyViewer, domainId: string, journeyId: string) {
  const row = await prisma.onboardingJourney.findFirst({
    where: { id: journeyId, domainId },
    select: { id: true, draft: true, collaborators: { select: { userId: true, role: true } }, ...CREATOR_SELECT },
  });
  if (!row) return null;
  const role = roleOn(viewer, row.collaborators);
  if (!role) return null;
  return {
    journey: { id: row.id, ...(await withLiveDecks(viewer.id, content(row.draft))) } as Journey,
    creator: await creatorOf(row),
    role,
    started: true,
    completed: [] as string[],
    preview: true,
    updateAvailable: false,
  };
}

const PERSON_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  photoUrl: true,
  daliEmail: true,
  dartmouthEmail: true,
  personalEmail: true,
  email: true,
} as const;

export interface JourneyPerson {
  id: string;
  name: string;
  email: string;
  photoUrl: string | null;
}

async function toPerson(u: {
  id: string;
  firstName: string | null;
  lastName: string | null;
  photoUrl: string | null;
  daliEmail: string | null;
  dartmouthEmail: string | null;
  personalEmail: string | null;
  email: string | null;
}): Promise<JourneyPerson> {
  return { id: u.id, name: fullName(u), email: primaryEmail(u) ?? u.email ?? "", photoUrl: await resolvePhotoUrl(u.photoUrl) };
}

export interface JourneyCollaborator extends JourneyPerson {
  role: JourneyRole;
}

async function collaboratorsOf(rows: { role: OnboardingJourneyRole; user: Parameters<typeof toPerson>[0] }[]) {
  const people = await Promise.all(
    rows.map(async (c) => ({ ...(await toPerson(c.user)), role: ROLE_FROM_DB[c.role] })),
  );
  // Owners first, then editors, each alphabetical.
  return people.sort((a, b) => (a.role !== b.role ? (a.role === "owner" ? -1 : 1) : a.name.localeCompare(b.name)));
}

/** The editor's view: the draft, what is live, and the save version. */
export async function loadEditorJourney(viewer: JourneyViewer, domainId: string, journeyId: string) {
  const row = await prisma.onboardingJourney.findFirst({
    where: { id: journeyId, domainId },
    select: {
      id: true,
      draft: true,
      published: true,
      updatedAt: true,
      collaborators: { select: { userId: true, role: true, user: { select: PERSON_SELECT } } },
      _count: { select: { progress: true, versions: true } },
    },
  });
  if (!row) return null;
  const role = roleOn(viewer, row.collaborators);
  const draft = { id: row.id, ...content(row.draft) } as Journey;
  if (!role) {
    if (!row.published) return null;
    const owners = await collaboratorsOf(row.collaborators.filter((c) => c.role === "Owner"));
    return { role: null, id: row.id, title: content(row.published).title, owners, isPublished: true } as const;
  }
  const published = row.published ? ({ id: row.id, ...content(row.published) } as Journey) : null;
  return {
    role,
    draft,
    published,
    everPublished: published !== null || row._count.versions > 0,
    learners: row._count.progress,
    staleDecks: published ? await staleDeckModules(viewer.id, published) : [],
    version: version(row.updatedAt),
  } as const;
}

/** Live modules whose Drive deck changed since it was copied in, so publishing again would bring the change to learners. */
async function staleDeckModules(userId: string, published: Journey): Promise<string[]> {
  if (!published.modules.some((m) => m.deck)) return [];
  const now = asJson(await withLiveDecks(userId, published)) as unknown as JourneyContent;
  return now.modules
    .filter((m, i) => m.deck?.copy && !sameContent(m.deck, published.modules[i].deck))
    .map((m) => m.id);
}

async function editableRow(viewer: JourneyViewer, journeyId: string) {
  const row = await prisma.onboardingJourney.findUnique({
    where: { id: journeyId },
    select: {
      id: true,
      domainId: true,
      draft: true,
      published: true,
      updatedAt: true,
      collaborators: { select: { userId: true, role: true } },
    },
  });
  if (!row) return null;
  const role = roleOn(viewer, row.collaborators);
  return role ? { row, role } : null;
}

export async function createJourney(
  viewer: JourneyViewer,
  domainId: string,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult<{ id: string }>> {
  if (!canCreateIn(viewer, domainId)) return fail(403, "You can't start journeys in this domain.");
  const row = await withEventsTx(tx, (db) =>
    insertJourney(db, { domainId, draft: createJourneyContent(), ownerId: viewer.id }, request),
  );
  return { ok: true, id: row.id };
}

async function insertJourney(
  db: EventTx,
  input: { domainId: string; draft: JourneyContent; ownerId: string; copiedFromId?: string },
  request?: Request,
) {
  const created = await db.onboardingJourney.create({
    data: {
      domainId: input.domainId,
      draft: asJson(input.draft),
      createdById: input.ownerId,
      collaborators: { create: { userId: input.ownerId, role: "Owner" } },
    },
    select: { id: true },
  });
  await emit(db, {
    type: "journey.created",
    entityId: created.id,
    actor: memberActor(input.ownerId),
    data: input.copiedFromId
      ? { domainId: input.domainId, copiedFromId: input.copiedFromId }
      : { domainId: input.domainId },
    request,
  });
  return created;
}

/** A new unpublished journey owned by the viewer: the draft for editors, the live version for everyone else. */
export async function duplicateJourney(
  viewer: JourneyViewer,
  journeyId: string,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult<{ id: string }>> {
  const row = await prisma.onboardingJourney.findUnique({
    where: { id: journeyId },
    select: {
      domainId: true,
      draft: true,
      published: true,
      publicizedAt: true,
      offering: { select: { id: true } },
      collaborators: { select: { userId: true, role: true } },
    },
  });
  if (!row) return fail(404, "Journey not found.");
  const role = roleOn(viewer, row.collaborators);
  const source = role ? row.draft : row.published;
  const visible =
    role !== null ||
    (row.published !== null &&
      (!row.offering || row.publicizedAt !== null || (await canUsePairedJourney(viewer.id, row.offering.id))));
  if (!source || !visible) return fail(404, "Journey not found.");
  if (!canCreateIn(viewer, row.domainId)) return fail(403, "You can't duplicate journeys in this domain.");
  const { recommended: _recommended, ...rest } = content(source);
  const draft = { ...rest, title: `${rest.title?.trim() || "Untitled journey"} (copy)` };
  const created = await withEventsTx(tx, (db) =>
    insertJourney(db, { domainId: row.domainId, draft, ownerId: viewer.id, copiedFromId: journeyId }, request),
  );
  return { ok: true, id: created.id };
}

/**
 * Saves the draft only if nobody else saved since `baseVersion`, so two
 * editors can't silently overwrite each other.
 */
export interface DraftConflict {
  /** The draft as it is now on the server. */
  theirs: JourneyContent;
  /** Both sides' changes merged, every conflict resolved to theirs. */
  merged: JourneyContent;
  conflicts: MergeConflict[];
  version: string;
}

export type SaveDraftResult =
  | JourneyResult<{ version: string; merged?: JourneyContent }>
  | { ok: false; status: 409; error: string; conflict: DraftConflict };

export async function saveDraft(
  viewer: JourneyViewer,
  journeyId: string,
  draft: JourneyContent,
  baseVersion: string,
  base?: JourneyContent,
): Promise<SaveDraftResult> {
  const found = await editableRow(viewer, journeyId);
  if (!found) return fail(404, "Journey not found.");
  const baseDate = new Date(baseVersion);
  if (Number.isNaN(baseDate.getTime())) return fail(400, "Missing version.");
  const { count } = await prisma.onboardingJourney.updateMany({
    where: { id: journeyId, updatedAt: baseDate },
    data: { draft: asJson(draft) },
  });
  if (count === 0) return mergeStaleSave(viewer, journeyId, draft, base);
  const saved = await prisma.onboardingJourney.findUniqueOrThrow({ where: { id: journeyId }, select: { updatedAt: true } });
  await recordRevision(prisma, { journeyId, authorId: viewer.id, kind: "edit", content: draft });
  if (!found.row.published) await pruneJourneyModuleLinks(journeyId, draft.modules, viewer.id);
  return { ok: true, version: version(saved.updatedAt) };
}

const STALE = "Someone else changed this journey. Reload to get their changes.";

/** A save based on an old version: merge it into the current draft when it can be, otherwise hand back the conflicts. */
async function mergeStaleSave(viewer: JourneyViewer, journeyId: string, mine: JourneyContent, base?: JourneyContent): Promise<SaveDraftResult> {
  if (!base) return fail(409, STALE);
  const fresh = await editableRow(viewer, journeyId);
  if (!fresh) return fail(409, STALE);
  const theirs = content(fresh.row.draft);
  const { merged, conflicts } = mergeJourney(base, mine, theirs);
  const valid = parseJourneyContent(JSON.parse(JSON.stringify(merged)));
  if (!valid) return fail(409, STALE);
  const currentVersion = version(fresh.row.updatedAt);
  if (conflicts.length > 0) {
    return { ok: false, status: 409, error: "Some changes overlap with someone else's.", conflict: { theirs, merged: valid, conflicts, version: currentVersion } };
  }
  const { count } = await prisma.onboardingJourney.updateMany({
    where: { id: journeyId, updatedAt: fresh.row.updatedAt },
    data: { draft: asJson(valid) },
  });
  if (count === 0) return fail(409, STALE);
  const saved = await prisma.onboardingJourney.findUniqueOrThrow({ where: { id: journeyId }, select: { updatedAt: true } });
  await recordRevision(prisma, { journeyId, authorId: viewer.id, kind: "edit", content: valid });
  if (!fresh.row.published) await pruneJourneyModuleLinks(journeyId, valid.modules, viewer.id);
  return { ok: true, version: version(saved.updatedAt), merged: valid };
}

// ─── History ─────────────────────────────────────────────────────────────────

const REVISION_WINDOW_MS = 10 * 60 * 1000;
const REVISION_LIMIT = 200;

type RevisionDb = Pick<typeof prisma, "onboardingJourneyRevision">;

/** Notes a new state of the draft. A person's edits close together share one entry; publishing and restoring always get their own. */
async function recordRevision(
  db: RevisionDb,
  input: { journeyId: string; authorId: string; kind: "edit" | "publish" | "restore"; content: JourneyContent; versionNumber?: number },
) {
  const latest = await db.onboardingJourneyRevision.findFirst({
    where: { journeyId: input.journeyId },
    orderBy: { createdAt: "desc" },
    select: { id: true, kind: true, authorId: true, createdAt: true, content: true },
  });
  if (input.kind === "edit" && latest) {
    if (sameContent(latest.content, input.content)) return;
    if (latest.kind === "edit" && latest.authorId === input.authorId && Date.now() - latest.createdAt.getTime() < REVISION_WINDOW_MS) {
      await db.onboardingJourneyRevision.update({ where: { id: latest.id }, data: { content: asJson(input.content), createdAt: new Date() } });
      return;
    }
  }
  await db.onboardingJourneyRevision.create({
    data: {
      journeyId: input.journeyId,
      authorId: input.authorId,
      kind: input.kind,
      versionNumber: input.versionNumber ?? null,
      content: asJson(input.content),
    },
  });
  const stale = await db.onboardingJourneyRevision.findMany({
    where: { journeyId: input.journeyId },
    orderBy: { createdAt: "desc" },
    skip: REVISION_LIMIT,
    select: { id: true },
  });
  if (stale.length > 0) {
    await (db as typeof prisma).onboardingJourneyRevision.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });
  }
}

export interface RevisionEntry {
  id: string;
  createdAt: string;
  kind: "edit" | "publish" | "restore";
  versionNumber: number | null;
  author: JourneyCreator | null;
  changes: string[];
}

/** The draft's edit history, newest first, each with a plain list of what it changed. */
export async function listRevisions(viewer: JourneyViewer, journeyId: string, limit = 50): Promise<JourneyResult<{ revisions: RevisionEntry[] }>> {
  const found = await editableRow(viewer, journeyId);
  if (!found) return fail(404, "Journey not found.");
  const rows = await prisma.onboardingJourneyRevision.findMany({
    where: { journeyId },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    select: { id: true, createdAt: true, kind: true, versionNumber: true, content: true, author: CREATOR_FIELDS },
  });
  const revisions: RevisionEntry[] = [];
  for (let i = 0; i < Math.min(rows.length, limit); i++) {
    const r = rows[i];
    const before = rows[i + 1];
    revisions.push({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      kind: r.kind as RevisionEntry["kind"],
      versionNumber: r.versionNumber,
      author: await creatorOf({ createdBy: r.author }),
      changes: before ? describeChanges(content(before.content), content(r.content)) : [],
    });
  }
  return { ok: true, revisions };
}

/** Puts an earlier state back as the draft, as a new entry in the history. */
export async function restoreRevision(viewer: JourneyViewer, journeyId: string, revisionId: string): Promise<JourneyResult<{ version: string }>> {
  const found = await editableRow(viewer, journeyId);
  if (!found) return fail(404, "Journey not found.");
  const revision = await prisma.onboardingJourneyRevision.findFirst({ where: { id: revisionId, journeyId }, select: { content: true } });
  if (!revision) return fail(404, "That version no longer exists.");
  const restored = parseJourneyContent(revision.content);
  if (!restored) return fail(400, "That version can't be restored.");
  const saved = await prisma.onboardingJourney.update({ where: { id: journeyId }, data: { draft: asJson(restored) }, select: { updatedAt: true } });
  await recordRevision(prisma, { journeyId, authorId: viewer.id, kind: "restore", content: restored });
  if (!found.row.published) await pruneJourneyModuleLinks(journeyId, restored.modules, viewer.id);
  return { ok: true, version: version(saved.updatedAt) };
}

/** The newest snapshot, made now when what is live isn't in it (journeys published before versioning existed). */
async function snapshotOf(db: EventTx, journeyId: string, live: Prisma.JsonValue) {
  const latest = await db.onboardingJourneyVersion.findFirst({
    where: { journeyId },
    orderBy: { number: "desc" },
    select: { id: true, number: true, content: true },
  });
  if (latest && sameContent(latest.content, live)) return latest;
  return db.onboardingJourneyVersion.create({
    data: { journeyId, number: (latest?.number ?? 0) + 1, content: live as Prisma.InputJsonValue },
    select: { id: true, number: true, content: true },
  });
}

/** Keeps everyone who started on what is live now, so a change can't move or drop their work. */
async function pinLearners(db: EventTx, journeyId: string, versionId: string) {
  // Raw so updatedAt stays put: it is each student's last activity.
  await db.$executeRaw`UPDATE "OnboardingJourneyProgress" SET "versionId" = ${versionId} WHERE "journeyId" = ${journeyId} AND "versionId" IS NULL`;
}

/** People who started and aren't on `live`, so they get offered it. */
async function countOffered(journeyId: string, live: JourneyContent): Promise<number> {
  const pins = await prisma.onboardingJourneyProgress.groupBy({
    by: ["versionId"],
    where: { journeyId, versionId: { not: null } },
    _count: true,
  });
  if (pins.length === 0) return 0;
  const versions = await prisma.onboardingJourneyVersion.findMany({
    where: { id: { in: pins.map((p) => p.versionId!) } },
    select: { id: true, content: true },
  });
  const behind = new Set(versions.filter((v) => !sameContent(v.content, live)).map((v) => v.id));
  return pins.reduce((n, p) => n + (behind.has(p.versionId!) ? p._count : 0), 0);
}

/**
 * Saves the editor's draft and makes it live in one step, snapshotting a new
 * version, under the same version check as saveDraft. When it was already
 * live, everyone who started is pinned to what they had first.
 */
export async function publishJourney(
  viewer: JourneyViewer,
  journeyId: string,
  draft: JourneyContent,
  baseVersion: string,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult<{ version: string; offered: number }>> {
  const found = await editableRow(viewer, journeyId);
  if (!found) return fail(404, "Journey not found.");
  if (validateJourney(draft).length > 0) return fail(400, "Fix the listed issues before publishing.");
  const base = new Date(baseVersion);
  if (Number.isNaN(base.getTime())) return fail(400, "Missing version.");
  const decks = await copyJourneyDecks(viewer.id, draft, request);
  if (decks.issues.length > 0) return fail(400, decks.issues.join(" "));
  const live = decks.content;
  const before = found.row.published;
  if (before && sameContent(before, live)) {
    const same = await saveDraft(viewer, journeyId, live, baseVersion);
    return same.ok ? { ok: true, version: same.version, offered: 0 } : fail(same.status, same.error);
  }
  const conflict = await withEventsTx(tx, async (db) => {
    const { count } = await db.onboardingJourney.updateMany({
      where: { id: journeyId, updatedAt: base },
      data: { draft: asJson(live), published: asJson(live), publishedAt: new Date() },
    });
    if (count === 0) return true;
    let last = await db.onboardingJourneyVersion.findFirst({ where: { journeyId }, orderBy: { number: "desc" }, select: { number: true } });
    if (before) {
      const snapshot = await snapshotOf(db, journeyId, before);
      await pinLearners(db, journeyId, snapshot.id);
      last = snapshot;
    }
    const number = (last?.number ?? 0) + 1;
    await db.onboardingJourneyVersion.create({ data: { journeyId, number, content: asJson(live) } });
    await recordRevision(db, { journeyId, authorId: viewer.id, kind: "publish", versionNumber: number, content: live });
    await pruneJourneyModuleLinks(journeyId, live.modules, viewer.id, request, db);
    await emit(db, {
      type: "journey.published",
      entityId: journeyId,
      actor: memberActor(viewer.id),
      data: { domainId: found.row.domainId, versionNumber: number },
      request,
    });
    return false;
  });
  if (conflict) return fail(409, "Someone else changed this journey. Reload to get their changes.");
  const saved = await prisma.onboardingJourney.findUniqueOrThrow({ where: { id: journeyId }, select: { updatedAt: true } });
  return { ok: true, version: version(saved.updatedAt), offered: await countOffered(journeyId, live) };
}

/**
 * Takes a live journey down. Learners who already started are
 * pinned to the snapshot that was live, so they keep what they were doing;
 * new learners can't find or start it until it's published again.
 */
export async function unpublishJourney(
  viewer: JourneyViewer,
  journeyId: string,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult<{ version: string }>> {
  const found = await editableRow(viewer, journeyId);
  if (!found) return fail(404, "Journey not found.");
  const live = found.row.published;
  if (!live) return fail(400, "This journey isn't published.");
  await withEventsTx(tx, async (db) => {
    const latest = await snapshotOf(db, journeyId, live);
    await pinLearners(db, journeyId, latest.id);
    await db.onboardingJourney.update({ where: { id: journeyId }, data: { published: Prisma.DbNull, publishedAt: null } });
    await emit(db, {
      type: "journey.unpublished",
      entityId: journeyId,
      actor: memberActor(viewer.id),
      data: { domainId: found.row.domainId, versionNumber: latest.number },
      request,
    });
  });
  const saved = await prisma.onboardingJourney.findUniqueOrThrow({ where: { id: journeyId }, select: { updatedAt: true } });
  return { ok: true, version: version(saved.updatedAt) };
}

/**
 * Moves the viewer off their pinned snapshot onto the live content. Progress
 * keys the live version no longer has are dropped.
 */
export async function adoptLatestVersion(viewer: JourneyViewer, journeyId: string): Promise<JourneyResult> {
  const row = await prisma.onboardingJourney.findUnique({
    where: { id: journeyId },
    select: { published: true, progress: { where: { userId: viewer.id }, select: { id: true, completed: true, versionId: true } } },
  });
  const mine = row?.progress[0];
  if (!row || !mine) return fail(404, "Journey not found.");
  if (!row.published) return fail(400, "There's no newer version to switch to.");
  if (!mine.versionId) return fail(400, "You're already on the latest version.");
  const valid = progressKeys(content(row.published));
  await prisma.onboardingJourneyProgress.update({
    where: { id: mine.id },
    data: { versionId: null, completed: mine.completed.filter((k) => valid.has(k)) },
  });
  return { ok: true };
}

/**
 * Applies an edit to the latest saved draft, for callers without an editor
 * open (MCP). Uses the same version check as saveDraft and retries once if
 * someone saved in between. Returns the draft as saved.
 */
export async function editDraft(
  viewer: JourneyViewer,
  journeyId: string,
  edit: (draft: JourneyContent) => JourneyContent | Promise<JourneyContent>,
): Promise<JourneyResult<{ draft: Journey; version: string }>> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const found = await editableRow(viewer, journeyId);
    if (!found) return fail(404, "Journey not found.");
    const next = parseJourneyContent(JSON.parse(JSON.stringify(await edit(content(found.row.draft)))));
    if (!next) return fail(400, "That change would leave the journey invalid.");
    const saved = await saveDraft(viewer, journeyId, next, version(found.row.updatedAt));
    if (saved.ok) return { ok: true, draft: { id: journeyId, ...next }, version: saved.version };
    if (saved.status !== 409) return saved;
  }
  return fail(409, "The journey kept changing while saving. Try again.");
}

/** Throws away unpublished changes, restoring the last published snapshot. A journey that was never published is deleted instead. */
export async function discardDraft(
  viewer: JourneyViewer,
  journeyId: string,
  request?: Request,
): Promise<JourneyResult<{ deleted: boolean; version?: string }>> {
  const found = await editableRow(viewer, journeyId);
  if (!found) return fail(404, "Journey not found.");
  const latest =
    found.row.published ??
    (
      await prisma.onboardingJourneyVersion.findFirst({
        where: { journeyId },
        orderBy: { number: "desc" },
        select: { content: true },
      })
    )?.content ??
    null;
  if (latest === null) {
    if (found.role !== "owner") return fail(403, "Only owners can delete a journey.");
    await removeJourney(viewer, journeyId, found.row.domainId, request);
    return { ok: true, deleted: true };
  }
  const saved = await prisma.onboardingJourney.update({
    where: { id: journeyId },
    data: { draft: latest as Prisma.InputJsonValue },
    select: { updatedAt: true },
  });
  await recordRevision(prisma, { journeyId, authorId: viewer.id, kind: "restore", content: content(latest) });
  await pruneJourneyModuleLinks(journeyId, content(latest).modules, viewer.id, request);
  return { ok: true, deleted: false, version: version(saved.updatedAt) };
}

async function removeJourney(viewer: JourneyViewer, journeyId: string, domainId: string, request?: Request, tx?: EventTx) {
  await withEventsTx(tx, async (db) => {
    await pruneJourneyModuleLinks(journeyId, [], viewer.id, request, db);
    await db.onboardingJourney.delete({ where: { id: journeyId } });
    await emit(db, {
      type: "journey.deleted",
      entityId: journeyId,
      actor: memberActor(viewer.id),
      data: { domainId },
      request,
    });
  });
}

export async function deleteJourney(
  viewer: JourneyViewer,
  journeyId: string,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult> {
  const found = await editableRow(viewer, journeyId);
  if (!found) return fail(404, "Journey not found.");
  if (found.role !== "owner") return fail(403, "Only owners can delete a journey.");
  await removeJourney(viewer, journeyId, found.row.domainId, request, tx);
  return { ok: true };
}

/** Moves a journey to another domain. Owners only, and only into a domain the viewer can start journeys in. */
export async function moveJourney(
  viewer: JourneyViewer,
  journeyId: string,
  toDomainId: string,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult<{ domainId: string }>> {
  const found = await editableRow(viewer, journeyId);
  if (!found) return fail(404, "Journey not found.");
  if (found.role !== "owner") return fail(403, "Only owners can move a journey.");
  if (!canCreateIn(viewer, toDomainId)) return fail(403, "You can't move journeys into this domain.");
  const fromDomainId = found.row.domainId;
  if (fromDomainId === toDomainId) return fail(400, "It's already in this domain.");
  const target = await prisma.domain.findUnique({ where: { id: toDomainId }, select: { id: true } });
  if (!target) return fail(404, "Domain not found.");
  await withEventsTx(tx, async (db) => {
    await db.onboardingJourney.update({ where: { id: journeyId }, data: { domainId: toDomainId } });
    await emit(db, {
      type: "journey.moved",
      entityId: journeyId,
      actor: memberActor(viewer.id),
      data: { fromDomainId, toDomainId },
      request,
    });
  });
  return { ok: true, domainId: toDomainId };
}

// ─── Progress ────────────────────────────────────────────────────────────────

export async function startJourney(
  viewer: JourneyViewer,
  journeyId: string,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult> {
  const row = await prisma.onboardingJourney.findUnique({
    where: { id: journeyId },
    select: { published: true, progress: { where: { userId: viewer.id }, select: { id: true } } },
  });
  if (!row?.published) return fail(404, "Journey not found.");
  if (row.progress.length > 0) return { ok: true };
  await withEventsTx(tx, async (db) => {
    const { count } = await db.onboardingJourneyProgress.createMany({
      data: [{ journeyId, userId: viewer.id }],
      skipDuplicates: true,
    });
    if (count === 0) return;
    await emit(db, {
      type: "journey.progress.started",
      entityId: journeyId,
      actor: memberActor(viewer.id),
      data: {},
      request,
    });
  });
  return { ok: true };
}

/**
 * Records finished modules, labs and quizzes, applied in order so a module's
 * lab or quiz can be recorded in the same request as the module itself.
 * Refuses keys the journey doesn't have, modules whose prerequisites aren't
 * done, and modules whose lab or quiz isn't done.
 */
export async function completeSteps(
  viewer: JourneyViewer,
  journeyId: string,
  keys: string[],
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult<{ completed: string[] }>> {
  const row = await prisma.onboardingJourney.findUnique({
    where: { id: journeyId },
    select: {
      published: true,
      progress: { where: { userId: viewer.id }, select: { completed: true, version: { select: { content: true } } } },
    },
  });
  // A pinned learner works against their snapshot, not the live content.
  const effective = row?.progress[0]?.version?.content ?? row?.published;
  if (!row || !effective) return fail(404, "Journey not found.");
  if (keys.length === 0) return fail(400, "Nothing to record.");
  const journey = content(effective);
  const valid = progressKeys(journey);
  const done = new Set(row.progress[0]?.completed ?? []);
  const before = done.size;
  for (const key of keys) {
    if (!valid.has(key)) return fail(400, "That isn't part of this journey.");
    const mod = getModule(journey, key.split("#")[0]);
    if (!mod || getModuleStatus(mod, done) === "locked") return fail(400, "Finish the earlier modules first.");
    if (key === mod.id) {
      const missing = (["lab", "quiz"] as const).filter(
        (k) => (k === "lab" ? hasLab(mod) : mod.quiz) && !done.has(activityKey(mod.id, k)),
      );
      if (missing.length) return fail(400, `Finish the ${missing.join(" and ")} first.`);
    }
    if (key === activityKey(mod.id, "lab") && mod.studio && !(await labApproved(viewer.id, journeyId, mod.id, mod.studio))) {
      return fail(400, "A mentor needs to approve this lab first.");
    }
    done.add(key);
  }
  const completed = [...done];
  if (done.size !== before || row.progress.length === 0) {
    await withEventsTx(tx, async (db) => {
      await db.onboardingJourneyProgress.upsert({
        where: { journeyId_userId: { journeyId, userId: viewer.id } },
        create: { journeyId, userId: viewer.id, completed },
        update: { completed },
      });
      if (done.size === before) return;
      await emit(db, {
        type: "journey.progress.step_completed",
        entityId: journeyId,
        actor: memberActor(viewer.id),
        data: { keys: completed.slice(before) },
        request,
      });
    });
  }
  return { ok: true, completed };
}

export async function resetProgress(
  viewer: JourneyViewer,
  journeyId: string,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult> {
  await withEventsTx(tx, async (db) => {
    const { count } = await db.onboardingJourneyProgress.deleteMany({ where: { journeyId, userId: viewer.id } });
    if (count === 0) return;
    await emit(db, {
      type: "journey.progress.reset",
      entityId: journeyId,
      actor: memberActor(viewer.id),
      data: {},
      request,
    });
  });
  return { ok: true };
}

// ─── Access ──────────────────────────────────────────────────────────────────

export interface AccessEntry {
  id: string;
  title: string;
  creator: string | null;
  domain: JourneyDomain;
  isPublished: boolean;
  role: JourneyRole | null;
  people: JourneyCollaborator[];
}

export async function loadAccessEntries(viewer: JourneyViewer, filter: { id?: string } = {}): Promise<AccessEntry[]> {
  const rows = await prisma.onboardingJourney.findMany({
    where: { AND: [filter, visibleJourneyWhere(viewer)] },
    select: {
      id: true,
      draft: true,
      published: true,
      domain: { select: { code: true, displayName: true } },
      collaborators: { select: { userId: true, role: true, user: { select: PERSON_SELECT } } },
      ...CREATOR_SELECT,
    },
    orderBy: [{ domain: { displayName: "asc" } }, { createdAt: "asc" }],
  });
  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      creator: creatorName(row),
      title: (row.published ? content(row.published) : content(row.draft)).title,
      domain: toDomain(row.domain),
      isPublished: row.published !== null,
      role: roleOn(viewer, row.collaborators),
      people: await collaboratorsOf(row.collaborators),
    })),
  );
}

/** Lab members an owner can add to a journey. */
export async function listAddablePeople(): Promise<JourneyPerson[]> {
  const users = await prisma.user.findMany({
    where: ACTIVE_LAB_MEMBER_WHERE,
    select: PERSON_SELECT,
    orderBy: MEMBER_LIST_ORDER_BY,
  });
  return Promise.all(users.map(toPerson));
}

async function managedCollaborators(viewer: JourneyViewer, journeyId: string) {
  const collaborators = await prisma.onboardingJourneyCollaborator.findMany({
    where: { journeyId },
    select: { userId: true, role: true },
  });
  return roleOn(viewer, collaborators) === "owner" ? collaborators : null;
}

/** True when `userId` is the journey's only owner. */
export function isLastOwner(collaborators: { userId: string; role: OnboardingJourneyRole }[], userId: string): boolean {
  const owners = collaborators.filter((c) => c.role === "Owner");
  return owners.length === 1 && owners[0].userId === userId;
}

export async function addCollaborator(
  viewer: JourneyViewer,
  journeyId: string,
  userId: string,
  role: JourneyRole,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult> {
  const collaborators = await managedCollaborators(viewer, journeyId);
  if (!collaborators) return fail(403, "Only owners can change who has access.");
  if (collaborators.some((c) => c.userId === userId)) return { ok: true };
  const member = await prisma.user.findFirst({ where: { id: userId, ...ACTIVE_LAB_MEMBER_WHERE }, select: { id: true } });
  if (!member) return fail(400, "Only current lab members can be added.");
  await withEventsTx(tx, async (db) => {
    await db.onboardingJourneyCollaborator.create({ data: { journeyId, userId, role: ROLE_TO_DB[role] } });
    await emit(db, {
      type: "journey.access.granted",
      entityId: journeyId,
      actor: memberActor(viewer.id),
      data: { userId, role: ROLE_TO_DB[role] },
      request,
    });
  });
  return { ok: true };
}

export async function setCollaboratorRole(
  viewer: JourneyViewer,
  journeyId: string,
  userId: string,
  role: JourneyRole,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult> {
  const collaborators = await managedCollaborators(viewer, journeyId);
  if (!collaborators) return fail(403, "Only owners can change who has access.");
  if (role !== "owner" && isLastOwner(collaborators, userId)) return fail(400, "Every journey needs at least one owner.");
  const current = collaborators.find((c) => c.userId === userId);
  if (current?.role === ROLE_TO_DB[role]) return { ok: true };
  await withEventsTx(tx, async (db) => {
    const { count } = await db.onboardingJourneyCollaborator.updateMany({ where: { journeyId, userId }, data: { role: ROLE_TO_DB[role] } });
    if (count === 0) return;
    await emit(db, {
      type: "journey.access.role_changed",
      entityId: journeyId,
      actor: memberActor(viewer.id),
      data: { userId, from: current?.role ?? null, to: ROLE_TO_DB[role] },
      request,
    });
  });
  return { ok: true };
}

export async function removeCollaborator(
  viewer: JourneyViewer,
  journeyId: string,
  userId: string,
  request?: Request,
  tx?: EventTx,
): Promise<JourneyResult> {
  const collaborators = await managedCollaborators(viewer, journeyId);
  if (!collaborators) return fail(403, "Only owners can change who has access.");
  if (isLastOwner(collaborators, userId)) return fail(400, "Every journey needs at least one owner.");
  await withEventsTx(tx, async (db) => {
    const { count } = await db.onboardingJourneyCollaborator.deleteMany({ where: { journeyId, userId } });
    if (count === 0) return;
    await emit(db, {
      type: "journey.access.removed",
      entityId: journeyId,
      actor: memberActor(viewer.id),
      data: { userId },
      request,
    });
  });
  return { ok: true };
}
