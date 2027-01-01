import { isUploadedCover } from "~/education/lib/offering-cover.server";
import { prisma } from "~/lib/db.server";
import { termCodeOnOrAfter, termWindows, type TermWindow } from "~/lib/terms";
import { currentTerm, isCore } from "~/lib/roles";
import { isForeignKeyViolation } from "~/lib/prisma-errors";
import { afterCommit, emit, emitMany, memberActor, withEvents, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { emitOfferingUpdated, emitSessionUpdated } from "~/lib/offering-events.server";
import { notifyAdminsOfPromotion } from "~/lib/promotion-notify.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { resolveProjectCover } from "~/projects/lib/project-cover.server";
import { peopleByNetId } from "~/lib/dartmouth-people";
import { manageableOfferingIds, isOfferingManager } from "./access.server";
import { notifyExternalInstructorInvite } from "./notifications.server";
import { createOfferingApplicationForm } from "./application-form.server";
import type { OfferingStatus, OfferingType } from "~/generated/prisma/client";
import { termForOffering } from "./ce-credits.server";
import { isMultiSession, isOfferingType } from "./offering-type";
import { parseCompletionRule } from "./completion-rule";
import { expandSessionRepeat } from "./session-repeat";
import { deleteAssignmentRow } from "./assignments.server";
import { remindToCancelRoom, replaceEmsBookingsWithTypedRoom } from "./ems-booking.server";
import { checkSessionJourneyModules } from "./journey-link.server";
import { invitesGoOut, syncSessionInvites } from "./session-invite-sync.server";
import { APPLICATION_TZ, shiftWallClock, toWallClock, zonedDateTimeLocalToUtc } from "~/lib/timezone";

// ─── Reads ───────────────────────────────────────────────────────────────────

const offeringListInclude = {
  instructors: {
    select: {
      userId: true,
      user: { select: { firstName: true, lastName: true, photoUrl: true } },
    },
  },
  sessions: {
    orderBy: { sequence: "asc" as const },
    select: { id: true, datetime: true, location: true },
  },
};

const termOf = (o: { startsAt: Date | null; registrationOpensAt: Date }, terms: TermWindow[]) =>
  termCodeOnOrAfter(terms, o.startsAt ?? o.registrationOpensAt);

export type CatalogOffering = Awaited<ReturnType<typeof listCatalog>>[number];

/**
 * Published offerings for the catalog, plus per-offering approved counts and
 * (when `userId` is given) the caller's own application status.
 */
export async function listCatalog(userId?: string, opts: { includeArchived?: boolean } = {}) {
  const offerings = await prisma.educationOffering.findMany({
    where: opts.includeArchived
      ? { status: { in: ["Published", "Archived"] } }
      : { status: "Published" },
    include: offeringListInclude,
    orderBy: { startsAt: { sort: "asc", nulls: "last" } },
  });
  const [counts, terms] = await Promise.all([approvedCounts(offerings.map((o) => o.id)), termWindows()]);
  const mine = userId
    ? await prisma.educationApplication.findMany({
        where: { applicantUserId: userId, offeringId: { in: offerings.map((o) => o.id) } },
        select: { offeringId: true, status: true },
      })
    : [];
  const mineByOffering = new Map(mine.map((a) => [a.offeringId, a.status]));

  // Open (unsubmitted, not past-due) assignments per enrolled offering, so
  // waiting work is visible from the catalog instead of buried in the hub.
  const approvedIds = mine
    .filter((a) => a.status === "Approved")
    .map((a) => a.offeringId);
  const openByOffering = new Map<string, number>();
  if (userId && approvedIds.length > 0) {
    const assignments = await prisma.educationAssignment.findMany({
      where: {
        OR: [
          { offeringId: { in: approvedIds } },
          { session: { offeringId: { in: approvedIds } } },
        ],
      },
      select: {
        id: true,
        dueAt: true,
        offeringId: true,
        session: { select: { offeringId: true } },
      },
    });
    const submitted = new Set(
      (
        await prisma.educationSubmission.findMany({
          where: {
            studentId: userId,
            assignmentId: { in: assignments.map((a) => a.id) },
            submittedAt: { not: null },
          },
          select: { assignmentId: true },
        })
      ).map((s) => s.assignmentId),
    );
    const now = new Date();
    for (const a of assignments) {
      if (submitted.has(a.id)) continue;
      if (a.dueAt && a.dueAt <= now) continue;
      const oid = a.offeringId ?? a.session?.offeringId;
      if (!oid) continue;
      openByOffering.set(oid, (openByOffering.get(oid) ?? 0) + 1);
    }
  }

  const coverSrcs = await Promise.all(offerings.map((o) => resolveProjectCover(o.coverUrl)));
  return resolveInstructorPhotos(
    offerings.map((o, i) => ({
      ...shapeOffering(o),
      termCode: termOf(o, terms),
      coverSrc: coverSrcs[i] ?? null,
      approvedCount: counts.get(o.id) ?? 0,
      myStatus: mineByOffering.get(o.id) ?? null,
      openAssignments: openByOffering.get(o.id) ?? 0,
      locations: [
        ...new Set(o.sessions.map((s) => s.location?.trim()).filter((l): l is string => !!l)),
      ],
    })),
  );
}

/**
 * Every application the caller has made, across all offerings, newest first.
 * The "My applications" history — includes Rejected/Withdrawn and offerings that
 * have since been archived or closed out, which drop out of the live catalog.
 */
export async function listMyApplications(userId: string) {
  const apps = await prisma.educationApplication.findMany({
    where: { applicantUserId: userId },
    orderBy: { submittedAt: "desc" },
    select: {
      id: true,
      status: true,
      submittedAt: true,
      offering: {
        select: { id: true, title: true, type: true, endsAt: true, closedOutAt: true },
      },
      certificate: { select: { id: true } },
    },
  });
  return apps.map((a) => ({
    id: a.id,
    status: a.status,
    submittedAt: a.submittedAt,
    offeringId: a.offering.id,
    offeringTitle: a.offering.title,
    offeringType: a.offering.type,
    endsAt: a.offering.endsAt,
    closedOutAt: a.offering.closedOutAt,
    certificateId: a.certificate?.id ?? null,
  }));
}

/** Offerings the user can manage, all statuses. Core sees everything. */
export async function listManageable(userId: string) {
  const ids = await manageableOfferingIds(userId);
  if (ids !== "all" && ids.length === 0) return [];
  const offerings = await prisma.educationOffering.findMany({
    where: ids === "all" ? {} : { id: { in: ids } },
    include: offeringListInclude,
    orderBy: { createdAt: "desc" },
  });
  const [counts, terms] = await Promise.all([approvedCounts(offerings.map((o) => o.id)), termWindows()]);
  const pending = await prisma.educationApplication.groupBy({
    by: ["offeringId"],
    where: { offeringId: { in: offerings.map((o) => o.id) }, status: "Submitted" },
    _count: { _all: true },
  });
  const pendingByOffering = new Map(pending.map((p) => [p.offeringId, p._count._all]));
  return resolveInstructorPhotos(
    offerings.map((o) => ({
      ...shapeOffering(o),
      termCode: termOf(o, terms),
      approvedCount: counts.get(o.id) ?? 0,
      pendingCount: pendingByOffering.get(o.id) ?? 0,
    })),
  );
}

/**
 * The Teaching page's rows: every manageable offering plus what it needs next —
 * how far setup is, how many applications wait, and the earliest past session
 * nobody has marked attendance for.
 */
export async function listTeaching(userId: string) {
  const offerings = await listManageable(userId);
  if (offerings.length === 0) return [];
  const pastSessions = await prisma.educationSession.findMany({
    where: { offeringId: { in: offerings.map((o) => o.id) }, datetime: { lt: new Date() } },
    select: { id: true, offeringId: true, sequence: true, _count: { select: { attendances: true } } },
    orderBy: { sequence: "asc" },
  });
  const pastCount = new Map<string, number>();
  const unmarked = new Map<string, { id: string; sequence: number }>();
  for (const s of pastSessions) {
    pastCount.set(s.offeringId, (pastCount.get(s.offeringId) ?? 0) + 1);
    if (s._count.attendances === 0 && !unmarked.has(s.offeringId)) unmarked.set(s.offeringId, { id: s.id, sequence: s.sequence });
  }
  return offerings.map((o) => ({
    ...o,
    pastSessionCount: pastCount.get(o.id) ?? 0,
    unmarkedPastSession: unmarked.get(o.id) ?? null,
    setupLeft:
      (o.sessionCount > 0 ? 0 : 1) +
      (o.instructors.length > 0 ? 0 : 1) +
      (o.requiresReview && !o.applicationFormId ? 1 : 0),
  }));
}

export async function getOfferingDetail(offeringId: string) {
  const offering = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    include: {
      instructors: {
        select: {
          userId: true,
          user: { select: { firstName: true, lastName: true, photoUrl: true } },
        },
      },
      sessions: { orderBy: { sequence: "asc" } },
    },
  });
  if (!offering) return null;
  const counts = await approvedCounts([offering.id]);
  const instructors = await Promise.all(
    offering.instructors.map(async (i) => ({
      userId: i.userId,
      name: `${i.user.firstName} ${i.user.lastName}`.trim(),
      photoUrl: await resolvePhotoUrl(i.user.photoUrl),
    })),
  );
  return {
    ...offering,
    coverSrc: await resolveProjectCover(offering.coverUrl),
    photos: (
      await Promise.all(
        offering.photoKeys.map(async (key) => ({ key, src: await resolvePhotoUrl(key) })),
      )
    ).filter((p): p is { key: string; src: string } => p.src !== null),
    approvedCount: counts.get(offering.id) ?? 0,
    instructors,
  };
}

async function approvedCounts(offeringIds: string[]) {
  if (offeringIds.length === 0) return new Map<string, number>();
  const rows = await prisma.educationApplication.groupBy({
    by: ["offeringId"],
    where: { offeringId: { in: offeringIds }, status: "Approved" },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.offeringId, r._count._all]));
}

function shapeOffering(o: {
  id: string;
  type: OfferingType;
  title: string;
  iconEmoji: string | null;
  coverUrl: string | null;
  status: OfferingStatus;
  capacity: number;
  requiresReview: boolean;
  registrationOpensAt: Date;
  registrationClosesAt: Date;
  startsAt: Date | null;
  endsAt: Date | null;
  closedOutAt: Date | null;
  applicationFormId?: string | null;
  instructors: {
    userId: string;
    user: { firstName: string; lastName: string; photoUrl: string | null };
  }[];
  sessions: { id: string; datetime: Date }[];
}) {
  return {
    id: o.id,
    type: o.type,
    title: o.title,
    iconEmoji: o.iconEmoji,
    coverUrl: o.coverUrl,
    status: o.status,
    capacity: o.capacity,
    requiresReview: o.requiresReview,
    registrationOpensAt: o.registrationOpensAt,
    registrationClosesAt: o.registrationClosesAt,
    startsAt: o.startsAt,
    endsAt: o.endsAt,
    closedOutAt: o.closedOutAt,
    applicationFormId: o.applicationFormId ?? null,
    sessionCount: o.sessions.length,
    // Kept as plain strings for the cert/PDF servers that render names only.
    instructorNames: o.instructors.map((i) =>
      `${i.user.firstName} ${i.user.lastName}`.trim(),
    ),
    // `photoUrl` here is the raw stored value — resolveInstructorPhotos() swaps
    // it for a ready avatar src page-wide (de-duped) before it reaches a card.
    instructors: o.instructors.map((i) => ({
      userId: i.userId,
      name: `${i.user.firstName} ${i.user.lastName}`.trim(),
      photoUrl: i.user.photoUrl,
    })),
  };
}

// Resolve every distinct instructor avatar across a page of offerings once,
// then swap the raw keys for ready srcs. Instructors repeat heavily across a
// term's catalog, so de-duping by userId keeps this to a handful of presigns
// rather than one per (offering × instructor).
async function resolveInstructorPhotos<
  T extends { instructors: { userId: string; photoUrl: string | null }[] },
>(offerings: T[]): Promise<T[]> {
  const rawByUser = new Map<string, string | null>();
  for (const o of offerings) {
    for (const i of o.instructors) rawByUser.set(i.userId, i.photoUrl);
  }
  const resolved = new Map(
    await Promise.all(
      [...rawByUser].map(
        async ([userId, raw]) => [userId, await resolvePhotoUrl(raw)] as const,
      ),
    ),
  );
  return offerings.map((o) => ({
    ...o,
    instructors: o.instructors.map((i) => ({
      ...i,
      photoUrl: resolved.get(i.userId) ?? null,
    })),
  }));
}

// ─── Lightweight home-card summary ───────────────────────────────────────────

/**
 * Count-only summary of a user's education activity, for the home card.
 * Uses groupBy/count/aggregate instead of fetching full offering/session/
 * instructor rows, so it's much cheaper than listCatalog.
 */
export async function getHomeEducationSummary(userId: string): Promise<{
  enrolledCount: number;
  openOfferings: number;
  pendingCount: number;
  openAssignments: number;
}> {
  const now = new Date();

  const [myApps, openOfferingsCount] = await Promise.all([
    // All the user's applications against currently-Published offerings.
    prisma.educationApplication.findMany({
      where: {
        applicantUserId: userId,
        offering: { status: "Published" },
      },
      select: { offeringId: true, status: true },
    }),
    // Published offerings with registration window open right now.
    prisma.educationOffering.count({
      where: {
        status: "Published",
        registrationOpensAt: { lte: now },
        registrationClosesAt: { gte: now },
      },
    }),
  ]);

  const enrolledIds = myApps
    .filter((a) => a.status === "Approved")
    .map((a) => a.offeringId);
  const pendingCount = myApps.filter(
    (a) => a.status === "Submitted" || a.status === "Waitlisted",
  ).length;

  let openAssignments = 0;
  if (enrolledIds.length > 0) {
    // Count assignments that are due in the future and not yet submitted.
    const [assignmentIds, submittedIds] = await Promise.all([
      prisma.educationAssignment.findMany({
        where: {
          dueAt: { gt: now },
          OR: [
            { offeringId: { in: enrolledIds } },
            { session: { offeringId: { in: enrolledIds } } },
          ],
        },
        select: { id: true },
      }),
      prisma.educationSubmission.findMany({
        where: {
          studentId: userId,
          submittedAt: { not: null },
          assignment: {
            OR: [
              { offeringId: { in: enrolledIds } },
              { session: { offeringId: { in: enrolledIds } } },
            ],
          },
        },
        select: { assignmentId: true },
      }),
    ]);
    const submittedSet = new Set(submittedIds.map((s) => s.assignmentId));
    openAssignments = assignmentIds.filter((a) => !submittedSet.has(a.id)).length;
  }

  return {
    enrolledCount: enrolledIds.length,
    openOfferings: openOfferingsCount,
    pendingCount,
    openAssignments,
  };
}

// ─── Registration-window helper ──────────────────────────────────────────────

export function registrationOpen(
  o: { status: OfferingStatus; registrationOpensAt: Date; registrationClosesAt: Date },
  now = new Date(),
): boolean {
  return (
    o.status === "Published" &&
    o.registrationOpensAt <= now &&
    now <= o.registrationClosesAt
  );
}

// ─── Mutations (form-intent dispatch, mirrors forms-data.ts) ────────────────

export const OFFERING_PHOTO_PREFIX = "uploads/offering-photos/";
export const MAX_OFFERING_PHOTOS = 20;

function parseCoverUrl(formData: FormData): string | null | false {
  const value = String(formData.get("coverUrl") ?? "").trim();
  if (!value) return null;
  if (value.startsWith("pattern:") || isUploadedCover(value)) return value;
  return false;
}

type ActionResult =
  | { ok: true; id?: string; count?: number; removedReservations?: number[] }
  | { error: string; status: number };

const bad = (error: string, status = 400): ActionResult => ({ error, status });

// datetime-local / date inputs carry no zone. A session or registration window
// is a lab-local wall time, so anchor it to APPLICATION_TZ (ET) rather than the
// host zone (UTC on Fly). Displays already render in the viewer's zone, so this
// makes the round trip match what the instructor typed.
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:Z|[+-]\d{2}:?\d{2})?)?$/i;

function parseDate(value: FormDataEntryValue | null): Date | null {
  if (typeof value !== "string" || !DATE_TEXT.test(value.trim())) return null;
  return zonedDateTimeLocalToUtc(value, APPLICATION_TZ);
}

function validateRegistrationWindow(o: {
  registrationOpensAt: Date;
  registrationClosesAt: Date;
}): string | null {
  if (o.registrationOpensAt >= o.registrationClosesAt)
    return "Registration must open before it closes";
  return null;
}

/**
 * Recompute startsAt and endsAt from the offering's sessions AND
 * renumber the sessions so "Session N" always matches chronological order.
 * Called after every session add/update/delete/generate so both the catalog
 * dates and the session labels stay in sync with what instructors scheduled —
 * this is what keeps a Mon/Wed class from listing as "1, 2" then "3, 4" out of
 * date order. Renumbering only touches `sequence` (a display/order field);
 * attendance, assignments, and CE credits key off `sessionId`, so it's safe.
 * Zero sessions → dates set to null (offering is a draft stub).
 */
async function queueInviteCancellations(db: EventTx, eventIds: (string | null)[]): Promise<void> {
  const data = eventIds.filter((id): id is string => !!id).map((eventId) => ({ eventId }));
  if (data.length > 0) await db.educationInviteCancellation.createMany({ data, skipDuplicates: true });
}

export async function recomputeOfferingDates(offeringId: string, tx?: EventTx): Promise<void> {
  const sessions = await (tx ?? prisma).educationSession.findMany({
    where: { offeringId },
    // Ties (same start) fall back to id for a stable, deterministic order.
    orderBy: [{ datetime: "asc" }, { id: "asc" }],
    select: { id: true, sequence: true, datetime: true, endsAt: true },
  });
  // Renumber only the rows whose sequence drifted from chronological order, so
  // an unchanged schedule writes nothing.
  const renumber = sessions
    .map((s, i) => ({ id: s.id, seq: i + 1, current: s.sequence }))
    .filter((s) => s.seq !== s.current);
  const first = sessions[0];
  const last = sessions[sessions.length - 1];
  await withEventsTx(tx, async (db) => {
    for (const s of renumber) {
      await db.educationSession.update({ where: { id: s.id }, data: { sequence: s.seq } });
    }
    await db.educationOffering.update({
      where: { id: offeringId },
      data: first
        ? { startsAt: first.datetime, endsAt: last.endsAt ?? last.datetime }
        : { startsAt: null, endsAt: null },
    });
  });
}

/**
 * All offering/session/instructor mutations behind one formData dispatcher.
 * Callers gate access first: `create-offering` and `set-instructors` and
 * `delete-offering` are Core-only (re-checked here since one route action
 * serves both tiers); everything else needs offering-manager.
 */
export async function runOfferingAction(
  formData: FormData,
  actorId: string,
  request?: Request,
): Promise<ActionResult> {
  const intent = formData.get("intent");

  if (intent === "create-offering") {
    if (!(await isCore(actorId))) return bad("Core only", 403);
    const type = formData.get("type");
    if (!isOfferingType(type)) return bad("Invalid type");
    const title = String(formData.get("title") ?? "").trim();
    if (!title) return bad("Title is required");
    const capacity = Number(formData.get("capacity"));
    if (!Number.isInteger(capacity) || capacity < 1)
      return bad("Capacity must be a positive integer");
    const registrationOpensAt = parseDate(formData.get("registrationOpensAt"));
    const registrationClosesAt = parseDate(formData.get("registrationClosesAt"));
    if (!registrationOpensAt || !registrationClosesAt)
      return bad("Registration dates are required");
    const dateError = validateRegistrationWindow({ registrationOpensAt, registrationClosesAt });
    if (dateError) return bad(dateError);

    const coverUrl = parseCoverUrl(formData);
    if (coverUrl === false) return bad("Invalid cover");
    const createCompletionRule = isMultiSession(type) ? parseCompletionRule(formData) : {};

    const offering = await withEvents(async (db) => {
      const row = await db.educationOffering.create({
      data: {
        type,
        title,
        iconEmoji: String(formData.get("iconEmoji") ?? "").trim() || null,
        coverUrl,
        capacity,
        registrationOpensAt,
        registrationClosesAt,
        // Checkbox is authoritative: absent (unchecked) = RSVP auto-approve.
        requiresReview: formData.get("requiresReview") === "true",
        status: "Draft",
        ...createCompletionRule,
      },
      select: { id: true },
    });
      // Description doc room name, resolved by collabAuth's `eduoffering` branch.
      await db.educationOffering.update({
        where: { id: row.id },
        data: { descriptionDocId: `eduoffering:${row.id}:description` },
      });
      await emit(db, {
        type: "education.offering.created",
        entityId: row.id,
        actor: memberActor(actorId),
        data: { type, clonedFromId: null },
        request,
        auditMetadata: { title },
      });
      return row;
    });
    // Every offering gets its own application form, cloned from the education
    // template for its type. Instructors edit it at /forms/edit/:formId.
    await createOfferingApplicationForm(offering.id, actorId);
    return { ok: true, id: offering.id };
  }

  const offeringId = String(formData.get("offeringId") ?? "");
  if (!offeringId) return bad("offeringId is required");
  const offering = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    include: { sessions: { select: { id: true } } },
  });
  if (!offering) return bad("Offering not found", 404);
  if (!(await isOfferingManager(actorId, offeringId))) return bad("Forbidden", 403);

  switch (intent) {
    case "duplicate-offering": {
      // Clone an offering for a new run: core fields + sessions + instructors,
      // a fresh application form, as a Draft. Core-only, like creating one.
      if (!(await isCore(actorId))) return bad("Core only", 403);
      const src = await prisma.educationOffering.findUnique({
        where: { id: offeringId },
        select: {
          type: true,
          title: true,
          capacity: true,
          requiresReview: true,
          calendarEmail: true,
          completionThreshold: true,
          completionMinSessions: true,
          registrationOpensAt: true,
          registrationClosesAt: true,
          sessions: {
            orderBy: { sequence: "asc" },
            select: { sequence: true, title: true, datetime: true, endsAt: true, location: true },
          },
          instructors: { select: { userId: true } },
        },
      });
      if (!src) return bad("Offering not found", 404);

      // Compute the time delta to shift all sessions and registration dates.
      // The caller supplies a new datetime for the first session; we preserve
      // the spacing between all sessions and between registration window + first
      // session. If the source has no sessions, we copy dates as-is.
      // Parsed the same (ET-anchored) way sessions are stored, so the delta
      // against the stored first-session instant is a true wall-clock shift.
      const newFirstSession = parseDate(formData.get("firstSessionDate"));

      const oldFirstSession =
        src.sessions.length > 0 ? src.sessions[0].datetime : null;

      // deltaMs > 0 means the clone is shifted into the future; null means no shift.
      const deltaMs =
        newFirstSession && oldFirstSession
          ? toWallClock(newFirstSession, APPLICATION_TZ).getTime() -
            toWallClock(oldFirstSession, APPLICATION_TZ).getTime()
          : null;

      const shiftDate = (d: Date) =>
        deltaMs !== null ? shiftWallClock(d, deltaMs, APPLICATION_TZ) : d;

      const cloneTerm = await currentTerm();
      const created = await withEvents(async (db) => {
        const row = await db.educationOffering.create({
        data: {
          type: src.type,
          title: `${src.title} (copy)`,
          capacity: src.capacity,
          requiresReview: src.requiresReview,
          calendarEmail: src.calendarEmail,
          completionThreshold: src.completionThreshold,
          completionMinSessions: src.completionMinSessions,
          registrationOpensAt: shiftDate(src.registrationOpensAt),
          registrationClosesAt: shiftDate(src.registrationClosesAt),
          status: "Draft",
          sessions: {
            create: src.sessions.map((s) => ({
              sequence: s.sequence,
              title: s.title,
              datetime: shiftDate(s.datetime),
              endsAt: shiftDate(s.endsAt),
              location: s.location,
            })),
          },
        },
        select: { id: true },
      });
        await db.educationOffering.update({
          where: { id: row.id },
          data: { descriptionDocId: `eduoffering:${row.id}:description` },
        });
        // Re-assign the same instructors for the current term (a clone is a fresh run).
        if (cloneTerm && src.instructors.length > 0) {
          await db.instructorAssignment.createMany({
            data: src.instructors.map((i) => ({
              userId: i.userId,
              offeringId: row.id,
              termId: cloneTerm.id,
            })),
            skipDuplicates: true,
          });
        }
        await emit(db, {
          type: "education.offering.created",
          entityId: row.id,
          actor: memberActor(actorId),
          data: { type: src.type, clonedFromId: offeringId },
          request,
          auditMetadata: { title: `${src.title} (copy)` },
        });
        return row;
      });
      await createOfferingApplicationForm(created.id, actorId);
      await recomputeOfferingDates(created.id);
      return { ok: true, id: created.id };
    }
    case "set-photos": {
      const keys = formData.getAll("photoKey").map((k) => String(k));
      if (keys.length > MAX_OFFERING_PHOTOS) return bad(`Up to ${MAX_OFFERING_PHOTOS} photos`);
      if (keys.some((k) => !k.startsWith(OFFERING_PHOTO_PREFIX))) return bad("Invalid photo");
      await withEvents(async (db) => {
        await db.educationOffering.update({ where: { id: offeringId }, data: { photoKeys: keys } });
        await emitOfferingUpdated(db, { offeringId, fields: ["photoKeys"], actorId, request });
      });
      return { ok: true, id: offeringId };
    }

    case "update-offering": {
      const title = String(formData.get("title") ?? "").trim();
      if (!title) return bad("Title is required");
      const capacity = Number(formData.get("capacity"));
      if (!Number.isInteger(capacity) || capacity < 1)
        return bad("Capacity must be a positive integer");
      const registrationOpensAt = parseDate(formData.get("registrationOpensAt"));
      const registrationClosesAt = parseDate(formData.get("registrationClosesAt"));
      if (!registrationOpensAt || !registrationClosesAt)
        return bad("Registration dates are required");
      const dateError = validateRegistrationWindow({
        registrationOpensAt,
        registrationClosesAt,
      });
      if (dateError) return bad(dateError);

      const completionRule = isMultiSession(offering.type) ? parseCompletionRule(formData) : {};
      const coverUrl = parseCoverUrl(formData);
      if (coverUrl === false) return bad("Invalid cover");

      const data = {
        title,
        ...(formData.has("iconEmoji")
          ? { iconEmoji: String(formData.get("iconEmoji")).trim() || null }
          : {}),
        ...(formData.has("coverUrl") ? { coverUrl } : {}),
        capacity,
        registrationOpensAt,
        registrationClosesAt,
        requiresReview: formData.get("requiresReview") === "true",
        ...(formData.has("calendarEmail") ? { calendarEmail: String(formData.get("calendarEmail")).trim() || null } : {}),
        ...completionRule,
      };
      await withEvents(async (db) => {
        await db.educationOffering.update({ where: { id: offeringId }, data });
        await emitOfferingUpdated(db, { offeringId, fields: Object.keys(data), actorId, request });
      });
      return { ok: true, id: offeringId };
    }

    case "set-status": {
      const status = formData.get("status");
      if (status !== "Draft" && status !== "Published" && status !== "Archived")
        return bad("Invalid status");
      const allowed: Record<OfferingStatus, OfferingStatus[]> = {
        Draft: ["Published"],
        Published: ["Draft", "Archived"],
        Archived: ["Published"],
      };
      if (!allowed[offering.status].includes(status))
        return bad(`Cannot move from ${offering.status} to ${status}`);
      if (status === "Published") {
        if (offering.sessions.length === 0)
          return bad("Add at least one session before publishing");
        await recomputeOfferingDates(offeringId);
        const regError = validateRegistrationWindow(offering);
        if (regError) return bad(`Fix before publishing: ${regError.toLowerCase()}`);
      }
      await withEvents(async (db) => {
        await db.educationOffering.update({
          where: { id: offeringId },
          data: { status },
        });
        await emit(db, {
          type: "education.offering.status_changed",
          entityId: offeringId,
          actor: memberActor(actorId),
          data: { from: offering.status, to: status },
          request,
        });
      });
      return { ok: true, id: offeringId };
    }

    case "close-sign-up": {
      const now = new Date();
      if (offering.status !== "Published" || offering.registrationOpensAt >= now)
        return bad("Sign-up isn't open");
      if (offering.registrationClosesAt <= now) return { ok: true, id: offeringId };
      await withEvents(async (db) => {
        await db.educationOffering.update({ where: { id: offeringId }, data: { registrationClosesAt: now } });
        await emitOfferingUpdated(db, { offeringId, fields: ["registrationClosesAt"], actorId, request });
      });
      return { ok: true, id: offeringId };
    }

    case "delete-offering": {
      if (!(await isCore(actorId))) return bad("Core only", 403);
      if (offering.status !== "Draft")
        return bad("Only a draft can be deleted");
      const inUse = bad("This course has sign-ups, announcements or attendance, so it can't be deleted.");
      const [applied, announced, attended] = await Promise.all([
        prisma.educationApplication.count({ where: { offeringId } }),
        prisma.educationAnnouncement.count({ where: { offeringId } }),
        prisma.educationAttendance.count({ where: { session: { offeringId } } }),
      ]);
      if (applied + announced + attended > 0) return inUse;
      const deleted = await withEvents(async (db) => {
        await db.instructorAssignment.deleteMany({ where: { offeringId } });
        const invited = await db.educationSession.findMany({
          where: { offeringId, inviteEventId: { not: null } },
          select: { inviteEventId: true },
        });
        await queueInviteCancellations(db, invited.map((s) => s.inviteEventId));
        await db.educationSession.deleteMany({ where: { offeringId } });
        await db.educationOffering.delete({ where: { id: offeringId } });
        await emit(db, {
          type: "education.offering.deleted",
          entityId: offeringId,
          actor: memberActor(actorId),
          data: { type: offering.type },
          request,
          auditMetadata: { title: offering.title },
        });
        return true;
      }).catch((err) => {
        if (isForeignKeyViolation(err)) return false;
        throw err;
      });
      return deleted ? { ok: true } : inUse;
    }

    case "add-session": {
      const datetime = parseDate(formData.get("datetime"));
      if (!datetime) return bad("Session date/time is required");
      const endsAt = parseDate(formData.get("endsAt"));
      if (!endsAt) return bad("Session end time is required");
      if (endsAt <= datetime) return bad("Session end must be after its start");
      const recurrence = String(formData.get("recurrence") ?? "").trim();
      const slots = recurrence ? expandSessionRepeat(datetime, endsAt, recurrence) : null;
      if (slots?.length === 0) return bad("That repeat doesn't produce any sessions");
      const modules = formData.has("journeyModulesField")
        ? await checkSessionJourneyModules(offeringId, formData.getAll("journeyModuleId").map(String).filter(Boolean))
        : null;
      if (modules && "error" in modules) return bad(modules.error, modules.status);
      const last = await prisma.educationSession.findFirst({
        where: { offeringId },
        orderBy: { sequence: "desc" },
        select: { sequence: true },
      });
      const shared = {
        offeringId,
        title: String(formData.get("title") ?? "").trim() || null,
        location: String(formData.get("location") ?? "").trim() || null,
        notes: String(formData.get("notes") ?? "").trim() || null,
        recordingUrl: String(formData.get("recordingUrl") ?? "").trim() || null,
        ...(modules ? { journeyModuleIds: modules.ids } : {}),
      };
      let sequence = last?.sequence ?? 0;
      const ids = await withEvents(async (db) => {
        const rows = slots
          ? await db.educationSession.createManyAndReturn({
              data: slots.map((s) => ({ ...shared, sequence: (sequence += 1), datetime: s.datetime, endsAt: s.endsAt })),
              select: { id: true },
            })
          : [
              await db.educationSession.create({
                data: { ...shared, sequence: sequence + 1, datetime, endsAt },
                select: { id: true },
              }),
            ];
        if (slots) {
          await emitMany(
            db,
            rows.map((row) => ({
              type: "education.session.created" as const,
              entityId: row.id,
              actor: memberActor(actorId),
              data: { offeringId },
              request,
            })),
          );
        } else {
          await emit(db, {
            type: "education.session.created",
            entityId: rows[0]!.id,
            actor: memberActor(actorId),
            data: { offeringId },
            request,
          });
        }
        await recomputeOfferingDates(offeringId, db);
        return rows.map((r) => r.id);
      });
      return slots ? { ok: true, id: ids[0]!, count: ids.length } : { ok: true, id: ids[0]! };
    }

    case "generate-sessions": {
      // Two shapes:
      //  - Weekday mode (the UI): pick one or more weekdays + a start/end time +
      //    how many weeks, and get every class meeting across the range in one
      //    go. This is what lets a Mon/Wed class generate as interleaved dates
      //    rather than two separate mislabeled runs.
      //  - Interval mode (legacy / MCP generate_series): N sessions spaced
      //    intervalDays apart from a single start datetime.
      // Either way, recomputeOfferingDates renumbers everything chronologically
      // afterward, so "Session N" always follows the calendar.
      const location = String(formData.get("location") ?? "").trim() || null;
      const weekdays = formData
        .getAll("weekdays")
        .map((d) => Number.parseInt(String(d), 10))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);

      const draft: { datetime: Date; endsAt: Date }[] = [];
      if (weekdays.length > 0) {
        const startDate = String(formData.get("startDate") ?? "").trim();
        const startTime = String(formData.get("startTime") ?? "").trim();
        const endTime = String(formData.get("endTime") ?? "").trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return bad("Start date is required");
        if (!/^\d{2}:\d{2}$/.test(startTime)) return bad("Start time is required");
        if (!/^\d{2}:\d{2}$/.test(endTime) || endTime <= startTime) return bad("End time is required and must be after the start time");
        const weeks = Math.min(
          26,
          Math.max(1, Number.parseInt(String(formData.get("weeks") ?? "1"), 10) || 1),
        );
        // Anchor on the calendar date in UTC so getUTCDay() and the date string
        // stay off-by-one-proof; the wall-clock time is then combined with each
        // date and anchored to APPLICATION_TZ (ET) — identical to the single
        // add-session path, which routes through parseDate.
        const anchor = new Date(`${startDate}T00:00:00Z`);
        const anchorDay = anchor.getUTCDay();
        const uniqueWeekdays = [...new Set(weekdays)];
        for (let w = 0; w < weeks; w += 1) {
          for (const wd of uniqueWeekdays) {
            const offsetDays = ((wd - anchorDay + 7) % 7) + w * 7;
            const dateStr = new Date(anchor.getTime() + offsetDays * 86_400_000)
              .toISOString()
              .slice(0, 10);
            const datetime = parseDate(`${dateStr}T${startTime}`);
            const endsAt = parseDate(`${dateStr}T${endTime}`);
            if (!datetime || !endsAt) continue;
            draft.push({ datetime, endsAt });
          }
        }
      } else {
        const start = parseDate(formData.get("startDatetime"));
        if (!start) return bad("Start date/time is required");
        const durationMinutes = Number.parseInt(String(formData.get("durationMinutes") ?? ""), 10);
        if (!Number.isInteger(durationMinutes) || durationMinutes <= 0 || durationMinutes > 24 * 60)
          return bad("Session length in minutes is required");
        const count = Math.min(
          30,
          Math.max(1, Number.parseInt(String(formData.get("count") ?? "1"), 10) || 1),
        );
        const intervalDays = Math.min(
          30,
          Math.max(1, Number.parseInt(String(formData.get("intervalDays") ?? "7"), 10) || 7),
        );
        for (let i = 0; i < count; i += 1) {
          const datetime = shiftWallClock(start, i * intervalDays * 86_400_000, APPLICATION_TZ);
          draft.push({ datetime, endsAt: new Date(datetime.getTime() + durationMinutes * 60_000) });
        }
      }

      if (draft.length === 0) return bad("Pick at least one day to schedule");
      // Order chronologically and cap the batch — the recompute renumbers, but a
      // sane starting sequence keeps createMany tidy.
      draft.sort((a, b) => a.datetime.getTime() - b.datetime.getTime());
      const capped = draft.slice(0, 60);
      const last = await prisma.educationSession.findFirst({
        where: { offeringId },
        orderBy: { sequence: "desc" },
        select: { sequence: true },
      });
      let sequence = last?.sequence ?? 0;
      const rows = capped.map((d) => ({
        offeringId,
        sequence: (sequence += 1),
        datetime: d.datetime,
        endsAt: d.endsAt,
        location,
      }));
      await withEvents(async (db) => {
        const created = await db.educationSession.createManyAndReturn({ data: rows, select: { id: true } });
        await emitMany(
          db,
          created.map((row) => ({
            type: "education.session.created" as const,
            entityId: row.id,
            actor: memberActor(actorId),
            data: { offeringId },
            request,
          })),
        );
        await recomputeOfferingDates(offeringId, db);
      });
      return { ok: true };
    }

    case "update-session": {
      const sessionId = String(formData.get("sessionId") ?? "");
      const session = await prisma.educationSession.findUnique({
        where: { id: sessionId },
        select: { offeringId: true, location: true },
      });
      if (!session || session.offeringId !== offeringId)
        return bad("Session not found", 404);
      const datetime = parseDate(formData.get("datetime"));
      if (!datetime) return bad("Session date/time is required");
      const endsAt = parseDate(formData.get("endsAt"));
      if (!endsAt) return bad("Session end time is required");
      if (endsAt <= datetime) return bad("Session end must be after its start");
      const modules = formData.has("journeyModulesField")
        ? await checkSessionJourneyModules(offeringId, formData.getAll("journeyModuleId").map(String).filter(Boolean))
        : null;
      if (modules && "error" in modules) return bad(modules.error, modules.status);
      const data = {
        title: String(formData.get("title") ?? "").trim() || null,
        datetime,
        endsAt,
        location: String(formData.get("location") ?? "").trim() || null,
        notes: String(formData.get("notes") ?? "").trim() || null,
        recordingUrl: String(formData.get("recordingUrl") ?? "").trim() || null,
        ...(modules ? { journeyModuleIds: modules.ids } : {}),
      };
      let removedReservations: number[] = [];
      await withEvents(async (db) => {
        if (data.location !== session.location) {
          removedReservations = await replaceEmsBookingsWithTypedRoom(db, offeringId, [sessionId], data.location);
        }
        await db.educationSession.update({ where: { id: sessionId }, data });
        await emitSessionUpdated(db, { sessionId, offeringId, fields: Object.keys(data), actorId, request });
        await recomputeOfferingDates(offeringId, db);
      });
      return { ok: true, id: sessionId, removedReservations };
    }

    case "set-sessions-location": {
      const sessionIds = [...new Set(formData.getAll("sessionId").map(String).filter(Boolean))];
      if (sessionIds.length === 0) return bad("Pick at least one session");
      const found = await prisma.educationSession.findMany({
        where: { id: { in: sessionIds }, offeringId },
        select: { id: true },
      });
      if (found.length !== sessionIds.length) return bad("Session not found", 404);
      const location = String(formData.get("location") ?? "").trim() || null;
      let removedReservations: number[] = [];
      await withEvents(async (db) => {
        removedReservations = await replaceEmsBookingsWithTypedRoom(db, offeringId, sessionIds, location);
        await db.educationSession.updateMany({ where: { id: { in: sessionIds } }, data: { location } });
        for (const sessionId of sessionIds) {
          await emitSessionUpdated(db, { sessionId, offeringId, fields: ["location"], actorId, request });
        }
      });
      return { ok: true, count: sessionIds.length, removedReservations };
    }

    case "send-session-invites": {
      if (!invitesGoOut()) return bad("Calendar invites only go out from the live DALI OS", 409);
      let result: Awaited<ReturnType<typeof syncSessionInvites>>;
      try {
        result = await syncSessionInvites({ now: new Date(), offeringId });
      } catch (err) {
        return bad(err instanceof Error ? err.message : "Couldn't send the invites", 502);
      }
      if (result.failed) return bad("Some invites didn't send. Try again in a minute.", 502);
      return { ok: true, count: result.items ?? 0 };
    }
    case "delete-session": {
      const sessionId = String(formData.get("sessionId") ?? "");
      const session = await prisma.educationSession.findUnique({
        where: { id: sessionId },
        select: {
          offeringId: true,
          inviteEventId: true,
          sequence: true,
          title: true,
          datetime: true,
          endsAt: true,
          emsBooking: {
            select: { emsReservationId: true, emsSummaryLink: true, roomName: true, approvalStatus: true },
          },
          _count: { select: { attendances: true } },
          assignments: { select: { id: true, _count: { select: { submissions: true } } } },
        },
      });
      if (!session || session.offeringId !== offeringId)
        return bad("Session not found", 404);
      if (session._count.attendances > 0)
        return bad("This session has attendance records and can't be deleted");
      if (session.assignments.some((a) => a._count.submissions > 0))
        return bad("Students have already submitted work for this session's assignments, so it can't be deleted");
      await withEvents(async (db) => {
        await queueInviteCancellations(db, [session.inviteEventId]);
        await remindToCancelRoom(db, session);
        for (const { id } of session.assignments) {
          await deleteAssignmentRow(db, { assignmentId: id, offeringId, actorId, request });
        }
        await db.page.updateMany({ where: { sessionId }, data: { sessionId: null } });
        await db.projectFile.updateMany({ where: { sessionId }, data: { sessionId: null } });
        await db.educationSession.delete({ where: { id: sessionId } });
        await emit(db, {
          type: "education.session.deleted",
          entityId: sessionId,
          actor: memberActor(actorId),
          data: { offeringId },
          request,
        });
        await recomputeOfferingDates(offeringId, db);
      });
      return { ok: true };
    }

    case "set-instructors": {
      if (!(await isCore(actorId))) return bad("Core only", 403);
      // One repeated field per selected instructor (checkbox-native).
      const userIds = formData
        .getAll("userIds")
        .map((v) => String(v))
        .filter(Boolean);
      const term = await termForOffering(prisma, offeringId);
      if (!term) return bad("No term covers this offering's dates", 500);
      const priorInstructorIds = new Set(
        (
          await prisma.instructorAssignment.findMany({
            where: { offeringId },
            select: { userId: true },
          })
        ).map((i) => i.userId),
      );
      // Only member instructors are managed by this picker — external
      // (non-DALI) instructors are added/removed via the dedicated intents
      // below, so the destructive replace must not sweep them out.
      await withEvents(async (db) => {
        await db.instructorAssignment.deleteMany({
          where: { offeringId, user: { daliMember: { isNot: null } } },
        });
        await db.instructorAssignment.createMany({
          data: userIds.map((userId) => ({ userId, offeringId, termId: term.id })),
          skipDuplicates: true,
        });
        await emit(db, {
          type: "education.instructors.changed",
          entityId: offeringId,
          actor: memberActor(actorId),
          data: { userIds },
          request,
        });
        // Becoming an instructor is a pay-affecting promotion — tell admins about
        // newly-added instructors (issue #1001). Removals are intentionally silent.
        afterCommit(() => {
          for (const userId of userIds) {
            if (priorInstructorIds.has(userId)) continue;
            void notifyAdminsOfPromotion({
              userId,
              actorId,
              summary: `was made an instructor for ${offering.title}`,
            }).catch((err) => console.error("promotion notify (instructor) failed", err));
          }
        });
      });
      return { ok: true, id: offeringId };
    }

    case "invite-external-instructor": {
      // Core-only: bring a non-DALI Dartmouth person in as an instructor for
      // this offering. Provisions a shell User keyed on NetID (converges with
      // any existing applicant/student row), assigns them for the current term,
      // and emails an invite. They authenticate with Dartmouth SSO — no dali
      // email is issued.
      if (!(await isCore(actorId))) return bad("Core only", 403);
      const netId = String(formData.get("netId") ?? "").trim().toLowerCase();
      const firstName = String(formData.get("firstName") ?? "").trim();
      const lastName = String(formData.get("lastName") ?? "").trim();
      if (!netId) return bad("NetID is required");
      if (!firstName || !lastName) return bad("First and last name are required");
      const term = await termForOffering(prisma, offeringId);
      if (!term) return bad("No term covers this offering's dates", 500);

      // Verify a real Dartmouth account exists before creating a shell user.
      // peopleByNetId returns null on 404 and throws on transport errors.
      const person = await peopleByNetId(netId).catch(() => undefined);
      if (person === undefined)
        return bad("Couldn't reach the Dartmouth directory. Try again.", 502);
      if (person === null)
        return bad(`No Dartmouth account found for NetID "${netId}"`, 404);

      // Upsert by netId: whether they applied first or are invited first, it's
      // one account.
      const invited = await withEvents(async (db) => {
        const user = await db.user.upsert({
          where: { netId },
          update: {},
          create: {
            netId,
            firstName,
            lastName,
            dartmouthEmail: `${netId}@dartmouth.edu`,
          },
          select: { id: true, firstName: true, dartmouthEmail: true, netId: true },
        });

        const already = await db.instructorAssignment.findFirst({
          where: { userId: user.id, offeringId, termId: term.id },
          select: { id: true },
        });
        if (already) return null;

        await db.instructorAssignment.create({
          data: { userId: user.id, offeringId, termId: term.id },
        });
        await emit(db, {
          type: "education.instructors.invited",
          entityId: offeringId,
          actor: memberActor(actorId),
          data: { userId: user.id },
          request,
          auditMetadata: { netId },
        });
        return user;
      });
      if (!invited) return { ok: true, id: offeringId };
      // Instructor = pay-affecting promotion (mirrors set-instructors).
      void notifyAdminsOfPromotion({
        userId: invited.id,
        actorId,
        summary: `was invited as an external instructor for ${offering.title}`,
      }).catch((err) =>
        console.error("promotion notify (external instructor) failed", err),
      );
      void notifyExternalInstructorInvite({
        user: invited,
        offeringId,
        offeringTitle: offering.title,
      }).catch((err) =>
        console.error("external instructor invite email failed", err),
      );
      return { ok: true, id: offeringId };
    }

    case "remove-external-instructor": {
      if (!(await isCore(actorId))) return bad("Core only", 403);
      const userId = String(formData.get("userId") ?? "");
      if (!userId) return bad("userId is required");
      await withEvents(async (db) => {
        const { count } = await db.instructorAssignment.deleteMany({
          where: { offeringId, userId },
        });
        if (count === 0) return;
        await emit(db, {
          type: "education.instructors.external_removed",
          entityId: offeringId,
          actor: memberActor(actorId),
          data: { userId },
          request,
        });
      });
      return { ok: true, id: offeringId };
    }
  }

  return bad("Unknown intent");
}
