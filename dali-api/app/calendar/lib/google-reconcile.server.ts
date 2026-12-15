import { randomUUID } from "node:crypto";
import { prisma } from "~/lib/db.server";
import { isFeatureEnabledForEveryone } from "~/lib/feature-flags.server";
import { notify } from "~/lib/notify.server";
import { syncMeetingShares } from "~/calendar/lib/meeting-shares.server";
import { ensureOccurrenceRoster } from "~/calendar/lib/meeting-roster.server";
import { expandOccurrences, googleSeriesBase } from "~/calendar/lib/meeting-occurrences";
import { listMeetingsWithOccurrenceIn } from "~/calendar/lib/due-meetings.server";
import { patchGoogleCalendarEvent } from "~/calendar/lib/google-calendar.server";
import { releaseEventRoomBookings, retimeEventRoomBookings } from "~/rooms/lib/rooms.server";
import { moveHoldsAfterCommit } from "~/rooms/lib/continuation-holds.server";
import { applyGoogleReconcile, type AppliedReconcile } from "~/calendar/lib/google-reconcile-apply.server";
import {
  discoverCalendarChanges,
  readGoogleForMeeting,
  WINDOW_AFTER_MS,
  WINDOW_BEFORE_MS,
  type ReaderMeeting,
} from "~/calendar/lib/google-reconcile-read.server";
import { occurrenceKeysOf } from "~/calendar/lib/occurrence-keys.server";
import type {
  DiscoveredSplit,
  FoldChild,
  GoogleReadResult,
  PlanContext,
  ReconcileNotice,
  Snapshot,
} from "~/calendar/lib/google-reconcile-plan";
import { jobFailures, type JobFailures } from "~/lib/job-failures.server";
import type { JobContext, JobResult } from "~/jobs/registry";

export const STALE_AFTER_MS = 5 * 60_000;
const PAGE_LOAD_TIMEOUT_MS = 1_500;
const NOTICE_REPEAT_MS = 7 * 24 * 3_600_000;
const CANCELLED_POLL_MS = 30 * 24 * 3_600_000;

export const googleReconcileEnabled = () => isFeatureEnabledForEveryone("google-reconcile");

const readerSelect = {
  id: true,
  title: true,
  organizerId: true,
  participantUserIds: true,
  externalEventId: true,
  iCalUID: true,
  organizerCalendarLinkId: true,
  organizerCalendarId: true,
  googleOrganizerEmail: true,
  googleEventOrigin: true,
  googleReadAt: true,
  status: true,
  cancelReason: true,
  continuesFromId: true,
} as const;

export function isGoogleGone(r: GoogleReadResult): boolean {
  if (!r.ok) return false;
  return r.organizerCopy ? r.organizerCopy.master.status === "cancelled" : r.organizerState === "not_found" && r.otherCopies.length === 0;
}

async function buildContext(meetingId: string, read: GoogleReadResult, splits: DiscoveredSplit[], now: Date): Promise<PlanContext> {
  const emails = new Set<string>();
  if (read.ok) {
    for (const c of [read.organizerCopy, ...read.otherCopies]) {
      for (const e of c?.master.attendeeEmails ?? []) emails.add(e);
    }
  }
  const usersByEmail = new Map<string, string>();
  if (emails.size > 0) {
    const users = await prisma.user.findMany({
      where: {
        daliMember: { isNot: null },
        OR: [
          { daliEmail: { in: [...emails], mode: "insensitive" } },
          { dartmouthEmail: { in: [...emails], mode: "insensitive" } },
        ],
      },
      select: { id: true, daliEmail: true, dartmouthEmail: true },
    });
    for (const u of users) {
      for (const e of [u.daliEmail, u.dartmouthEmail]) if (e) usersByEmail.set(e.toLowerCase(), u.id);
    }
  }

  const [notes, hours, recordings, present] = await Promise.all([
    prisma.page.findMany({ where: { meetingNoteId: meetingId, meetingOccurrenceStart: { not: null } }, select: { meetingOccurrenceStart: true } }),
    prisma.timeEntry.findMany({ where: { scheduledMeetingId: meetingId, occurrenceStart: { not: null } }, select: { occurrenceStart: true } }),
    prisma.meetingRecording.findMany({ where: { scheduledMeetingId: meetingId }, select: { occurrenceStart: true } }),
    prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meetingId, present: true }, select: { occurrenceStart: true } }),
  ]);
  const dataKeys = new Set<number>();
  for (const r of [...notes.map((n) => n.meetingOccurrenceStart), ...hours.map((h) => h.occurrenceStart), ...recordings.map((x) => x.occurrenceStart), ...present.map((a) => a.occurrenceStart)]) {
    if (r) dataKeys.add(r.getTime());
  }

  const childRows = await prisma.scheduledMeeting.findMany({
    where: { continuesFromId: meetingId, status: { not: "Cancelled" }, externalEventId: { not: null } },
    select: { ...readerSelect, selectedAt: true, durationMinutes: true, recurrenceRule: true },
  });
  const children: FoldChild[] = [];
  for (const child of childRows) {
    const outcome = await readGoogleForMeeting(child, { now, splits: [], revoked: new Set() });
    const googleGone = isGoogleGone(outcome.result);
    children.push({
      id: child.id,
      externalEventId: child.externalEventId,
      selectedAt: child.selectedAt,
      durationMinutes: child.durationMinutes,
      recurrenceRule: child.recurrenceRule,
      googleGone,
      hasLiveChild: (await prisma.scheduledMeeting.count({ where: { continuesFromId: child.id, status: { not: "Cancelled" } } })) > 0,
      keys: googleGone ? await occurrenceKeysOf(child.id, prisma) : [],
    });
  }
  const ownKeys = children.some((c) => c.googleGone) ? new Set(await occurrenceKeysOf(meetingId, prisma)) : new Set<number>();

  const splitIds = splits.map((s) => s.id);
  const known = splitIds.length
    ? await prisma.scheduledMeeting.findMany({
        where: { externalEventId: { in: splitIds }, status: { not: "Cancelled" } },
        select: { externalEventId: true },
      })
    : [];
  return { usersByEmail, dataKeys, knownExternalIds: new Set(known.map((k) => k.externalEventId!)), children, ownKeys };
}

async function afterCommit(applied: AppliedReconcile, now: Date) {
  await moveHoldsAfterCommit(applied.holdMoves);
  const ext = applied.externalEventId;
  if (ext && (applied.moved.length > 0 || applied.cancelledOccurrences.length > 0 || applied.seriesMoved)) {
    const holds = await prisma.roomBooking.findMany({
      where: { sourceEventId: ext, cancelledAt: null },
      select: { userId: true },
      distinct: ["userId"],
    });
    for (const { userId } of holds) {
      try {
        if (applied.seriesMoved) {
          await retimeEventRoomBookings({ userId, sourceEventId: ext, start: applied.seriesMoved.start, end: applied.seriesMoved.end, scope: "all" });
        }
        for (const m of applied.moved) {
          await retimeEventRoomBookings({
            userId,
            sourceEventId: ext,
            start: m.start,
            end: m.end,
            scope: applied.recurring ? "this" : "all",
            occurrenceStart: m.originalStart,
          });
        }
        for (const occurrenceStart of applied.cancelledOccurrences) {
          await releaseEventRoomBookings(userId, ext, applied.recurring ? { scope: "this", occurrenceStart } : { scope: "all" });
        }
      } catch (err) {
        console.error(`[google-reconcile] room hold follow failed for ${ext}`, err);
      }
    }
  }
  for (const id of new Set(applied.changedShares)) await syncMeetingShares(id);
  if (applied.addedUserIds.length > 0) {
    const row = await prisma.scheduledMeeting.findUnique({
      where: { id: applied.meetingId },
      select: { id: true, organizerId: true, participantUserIds: true, selectedAt: true, createdAt: true, durationMinutes: true, recurrenceRule: true, exceptions: true },
    });
    if (row?.selectedAt) {
      const next =
        expandOccurrences(row, row.exceptions, now, new Date(now.getTime() + 60 * 24 * 3_600_000))[0]?.originalStart ?? row.selectedAt;
      await ensureOccurrenceRoster(row, next);
    }
  }
}

const NOTICE_EVENT: Record<ReconcileNotice, "meeting.cancelled_in_google" | "meeting.google_conflict" | "meeting.google_delete_unconfirmed"> = {
  cancelled_in_google: "meeting.cancelled_in_google",
  google_conflict: "meeting.google_conflict",
  delete_unconfirmed: "meeting.google_delete_unconfirmed",
};

async function sendNotices(meetingId: string, title: string, organizerId: string, notices: ReconcileNotice[], runId: string, now: Date) {
  for (const notice of notices) {
    const kind = `notice.${notice}`;
    const recent = await prisma.googleReconcileLog.findFirst({
      where: { scheduledMeetingId: meetingId, kind, createdAt: { gte: new Date(now.getTime() - NOTICE_REPEAT_MS) } },
      select: { id: true },
    });
    if (recent) continue;
    await prisma.googleReconcileLog.create({ data: { scheduledMeetingId: meetingId, runId, kind } });
    try {
      const eventType = NOTICE_EVENT[notice];
      await notify({
        eventType,
        message: { copyKey: eventType, vars: { itemTitle: title }, link: `/calendar/meeting/${meetingId}` },
        recipients: [{ userId: organizerId }],
      });
    } catch (err) {
      console.error(`[google-reconcile] ${notice} notice for ${meetingId} failed`, err);
    }
  }
}

export type ReconcileResult = { status: "applied" | "unreadable" | "skipped"; changes: number; foldFlagged?: boolean; error?: string };

export async function reconcileMeeting(
  meetingId: string,
  opts: { now?: Date; splits?: DiscoveredSplit[]; revoked?: Set<string>; fromChild?: boolean } = {},
): Promise<ReconcileResult> {
  const now = opts.now ?? new Date();
  const meeting = await prisma.scheduledMeeting.findUnique({ where: { id: meetingId }, select: readerSelect });
  if (!meeting?.externalEventId) return { status: "skipped", changes: 0 };
  if (meeting.status === "Cancelled" && meeting.cancelReason !== "DeletedInGoogle") return { status: "skipped", changes: 0 };

  const reader: ReaderMeeting = meeting;
  const splits = opts.splits ?? [];
  const revoked = opts.revoked ?? new Set<string>();
  const outcome = await readGoogleForMeeting(reader, { now, splits, revoked });
  for (const id of outcome.revokedLinks) revoked.add(id);

  if (meeting.continuesFromId && !opts.fromChild && isGoogleGone(outcome.result)) {
    const parent = await reconcileMeeting(meeting.continuesFromId, { now, revoked, fromChild: true });
    const after = await prisma.scheduledMeeting.findUnique({ where: { id: meetingId }, select: { status: true, cancelReason: true } });
    if (after?.status === "Cancelled" && after.cancelReason === "Folded") return { status: "skipped", changes: 0 };
    if (parent.foldFlagged) return { status: "skipped", changes: 0 };
  }

  const runId = randomUUID();
  const ctx = await buildContext(meetingId, outcome.result, splits, now);
  const applied = await applyGoogleReconcile({
    meetingId,
    runId,
    read: outcome.result,
    ctx,
    now,
    readStatus: { error: outcome.error },
  });
  if (!applied) return { status: "skipped", changes: 0 };

  const foldFlags = applied.skipped.filter((reason) => reason.startsWith("fold_"));
  for (const reason of foldFlags) console.warn(`[google-reconcile] ${meetingId} not folded: ${reason}`);
  for (const reason of applied.skipped.filter((r) => r.startsWith("split_"))) {
    console.warn(`[google-reconcile] ${meetingId} split not adopted: ${reason}`);
  }
  await afterCommit(applied, now);
  await sendNotices(meetingId, meeting.title, meeting.organizerId, applied.notices, runId, now);
  const foldFlagged = foldFlags.length > 0;
  if (!outcome.result.ok) return { status: "unreadable", changes: applied.changes.length, foldFlagged, error: outcome.result.error };
  return { status: "applied", changes: applied.changes.length, foldFlagged };
}

const isStale = (readAt: Date | null, now: Date, ms = STALE_AFTER_MS) => !readAt || now.getTime() - readAt.getTime() > ms;

export async function reconcileForPageLoad(meetingId: string): Promise<void> {
  try {
    if (!(await googleReconcileEnabled())) return;
    const row = await prisma.scheduledMeeting.findUnique({
      where: { id: meetingId },
      select: { googleReadAt: true, externalEventId: true },
    });
    if (!row?.externalEventId || !isStale(row.googleReadAt, new Date(), 2 * 60_000)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const work = reconcileMeeting(meetingId).catch((err) => console.error(`[google-reconcile] page load ${meetingId} failed`, err));
    await Promise.race([work, new Promise<void>((resolve) => (timer = setTimeout(resolve, PAGE_LOAD_TIMEOUT_MS)))]);
    if (timer) clearTimeout(timer);
  } catch (err) {
    console.error(`[google-reconcile] page load ${meetingId} failed`, err);
  }
}

export function reconcileAfterResponse(meetingIds: string[]): void {
  const ids = [...new Set(meetingIds)].slice(0, 10);
  if (ids.length === 0) return;
  void (async () => {
    try {
      if (!(await googleReconcileEnabled())) return;
      const rows = await prisma.scheduledMeeting.findMany({
        where: { id: { in: ids }, externalEventId: { not: null }, status: { not: "Cancelled" } },
        select: { id: true, googleReadAt: true },
      });
      const revoked = new Set<string>();
      for (const row of rows) {
        if (!isStale(row.googleReadAt, new Date())) continue;
        await reconcileMeeting(row.id, { revoked });
      }
    } catch (err) {
      console.error("[google-reconcile] calendar load reconcile failed", err);
    }
  })();
}

export async function reconcileBeforeSend(meetingId: string, hasUnclaimedRecipient: boolean): Promise<boolean> {
  if (!hasUnclaimedRecipient) return false;
  try {
    if (!(await googleReconcileEnabled())) return false;
    const row = await prisma.scheduledMeeting.findUnique({ where: { id: meetingId }, select: { googleReadAt: true, externalEventId: true } });
    if (!row?.externalEventId || !isStale(row.googleReadAt, new Date())) return false;
    const result = await reconcileMeeting(meetingId);
    return result.status === "applied";
  } catch (err) {
    console.error(`[google-reconcile] before-send ${meetingId} failed`, err);
    return false;
  }
}

export async function readBeforeWrite(meetingId: string): Promise<void> {
  try {
    if (!(await googleReconcileEnabled())) return;
    await reconcileMeeting(meetingId);
  } catch (err) {
    console.error(`[google-reconcile] read-before-write ${meetingId} failed`, err);
  }
}

export async function recordPushedSnapshot(
  meetingId: string,
  values: { startIso: string | null; durationMinutes: number; rule: string | null; title: string },
): Promise<void> {
  const snapshot: Snapshot = values;
  await prisma.scheduledMeeting.update({ where: { id: meetingId }, data: { googleSnapshot: snapshot, googlePushPending: false } });
}

export async function markPushPending(meetingId: string): Promise<void> {
  await prisma.scheduledMeeting.update({ where: { id: meetingId }, data: { googlePushPending: true } });
}

async function retryPendingPushes(limit: number, failures: JobFailures): Promise<number> {
  const rows = await prisma.scheduledMeeting.findMany({
    where: { googlePushPending: true, status: "Confirmed", externalEventId: { not: null }, organizerCalendarLinkId: { not: null } },
    select: {
      id: true,
      title: true,
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      externalEventId: true,
      organizerCalendarId: true,
      organizerCalendarLinkId: true,
      googleEventOrigin: true,
    },
    orderBy: { googleReadAt: { sort: "asc", nulls: "first" } },
    take: limit,
  });
  let pushed = 0;
  for (const m of rows) {
    if (m.googleEventOrigin === "Tracked" || !m.selectedAt) continue;
    try {
      await patchGoogleCalendarEvent({
        linkId: m.organizerCalendarLinkId!,
        calendarId: m.organizerCalendarId ?? undefined,
        eventId: m.externalEventId!,
        summary: m.title,
        startIso: m.selectedAt.toISOString(),
        endIso: new Date(m.selectedAt.getTime() + m.durationMinutes * 60_000).toISOString(),
        recurrenceRule: m.recurrenceRule,
        sendUpdates: "all",
      });
      await recordPushedSnapshot(m.id, {
        startIso: m.selectedAt.toISOString(),
        durationMinutes: m.durationMinutes,
        rule: m.recurrenceRule,
        title: m.title,
      });
      pushed += 1;
    } catch (err) {
      failures.record(`push ${m.id}`, err);
    }
  }
  return pushed;
}

function ancestorsOf(id: string): string[] {
  const out: string[] = [];
  let cur = id;
  for (;;) {
    const next = cur.replace(/_R\d{8}(?:T\d{6}Z?)?$/, "");
    if (next === cur) return out;
    out.push(next);
    cur = next;
  }
}

const liveSelect = {
  id: true,
  externalEventId: true,
  iCalUID: true,
  googleReadAt: true,
  organizerCalendarLinkId: true,
  organizerCalendarId: true,
} as const;

export async function runGoogleMeetingSync({ now, settings }: JobContext): Promise<JobResult> {
  if (!(await googleReconcileEnabled())) return { items: 0, note: "flag off" };
  const revoked = new Set<string>();
  const limit = settings.maxMeetings ?? 40;

  const failures = jobFailures("google-meeting-sync");
  const discovery = await discoverCalendarChanges(now, revoked);
  let needsReconnect = 0;
  for (const e of discovery.errors) {
    if (e.error.kind === "revoked") {
      needsReconnect += 1;
      console.warn(`[google-reconcile] calendar link ${e.linkId} needs reconnecting: ${e.error.message}`);
    } else {
      failures.record(`calendar ${e.linkId}/${e.calendarId}`, e.error);
    }
  }

  const windowed = await listMeetingsWithOccurrenceIn({
    windowStart: new Date(now.getTime() - WINDOW_BEFORE_MS),
    windowEnd: new Date(now.getTime() + WINDOW_AFTER_MS),
    where: { externalEventId: { not: null } },
    select: liveSelect,
  });
  const healing = await prisma.googleReconcileLog.findMany({
    where: { kind: "cancel", createdAt: { gte: new Date(now.getTime() - CANCELLED_POLL_MS) } },
    select: { scheduledMeetingId: true },
    distinct: ["scheduledMeetingId"],
  });
  const healingRows = healing.length
    ? await prisma.scheduledMeeting.findMany({
        where: { id: { in: healing.map((h) => h.scheduledMeetingId) }, status: "Cancelled", cancelReason: "DeletedInGoogle" },
        select: liveSelect,
      })
    : [];
  const live = [...windowed, ...healingRows];

  const byExternal = new Map(live.filter((m) => m.externalEventId).map((m) => [m.externalEventId!, m]));
  const splitsFor = new Map<string, DiscoveredSplit[]>();
  let ignoredSplits = 0;
  for (const split of discovery.splits) {
    const target = [...(split.continuation ? [split.continuation.parentEventId] : []), ...ancestorsOf(split.id)].map((a) => byExternal.get(a)).find((m) => m !== undefined);
    if (!target) continue;
    if (
      target.organizerCalendarLinkId !== split.source.linkId ||
      (target.organizerCalendarId ?? "primary") !== split.source.calendarId
    ) {
      ignoredSplits += 1;
      console.warn(
        `[google-reconcile] split ${split.id} for ${target.id} ignored: read from calendar ${split.source.linkId}/${split.source.calendarId}, not the one the meeting is linked through`,
      );
      continue;
    }
    splitsFor.set(target.id, [...(splitsFor.get(target.id) ?? []), split]);
  }

  const isDirty = (m: { id: string; externalEventId: string | null; iCalUID: string | null }) =>
    splitsFor.has(m.id) ||
    (m.externalEventId !== null && (discovery.dirtyKeys.has(m.externalEventId) || discovery.dirtyKeys.has(googleSeriesBase(m.externalEventId)))) ||
    (m.iCalUID !== null && discovery.dirtyKeys.has(m.iCalUID));

  const ordered = [...live].sort((a, b) => {
    const da = isDirty(a) ? 0 : 1;
    const db = isDirty(b) ? 0 : 1;
    if (da !== db) return da - db;
    return (a.googleReadAt?.getTime() ?? 0) - (b.googleReadAt?.getTime() ?? 0);
  });
  const fresh = (m: { googleReadAt: Date | null }) => m.googleReadAt && now.getTime() - m.googleReadAt.getTime() < 10 * 60_000;
  const batch = ordered.filter((m) => isDirty(m) || !fresh(m)).slice(0, limit);

  let changes = 0;
  let read = 0;
  for (const m of batch) {
    try {
      const res = await reconcileMeeting(m.id, { now, splits: splitsFor.get(m.id), revoked });
      changes += res.changes;
      if (res.status === "unreadable") failures.record(`meeting ${m.id}`, res.error ?? "unreadable");
      else read += 1;
    } catch (err) {
      failures.record(`meeting ${m.id}`, err);
    }
  }
  const dirtyTotal = ordered.filter(isDirty).length;
  const dirtyDone = batch.filter(isDirty).length;
  if (dirtyDone >= dirtyTotal) await discovery.commit();

  const pushed = await retryPendingPushes(10, failures);
  const notes = [`${read} read, ${changes} changes, ${pushed} pushed`];
  if (needsReconnect > 0) notes.push(`${needsReconnect} calendar link(s) need reconnecting`);
  if (ignoredSplits > 0) notes.push(`${ignoredSplits} split(s) ignored from another calendar`);
  return { items: read + pushed, ...failures.result(), note: notes.join("; ") };
}
