import { prisma } from "~/lib/db.server";
import { SYSTEM, withEvents, type ActorInput, type EventTx } from "~/lib/events/emit.server";
import { recordMeetingCancelled, recordMeetingCreated, recordMeetingUpdated } from "~/calendar/lib/meeting-events.server";
import { maybeDeletedUpdate } from "~/calendar/lib/google-sync-ux";
import { rekeyOccurrences } from "~/calendar/lib/occurrence-keys.server";
import {
  planGoogleReconcile,
  pruneOptional,
  type ContinuationSpec,
  type GoogleReadResult,
  type PlanContext,
  type PlanMeeting,
  type ReconcileNotice,
  type ReconcileWrite,
  type Snapshot,
} from "~/calendar/lib/google-reconcile-plan";
import type { HoldMove } from "~/rooms/lib/continuation-holds.server";
import { withdrawRequestsForRemovedGuests } from "~/calendar/lib/excuse-requests.server";
import type { Prisma } from "~/generated/prisma/client";

export type ReadStatus = { error: string | null };

export type AppliedChange = { kind: string; before: unknown; after: unknown };

export type AppliedReconcile = {
  changes: AppliedChange[];
  notices: ReconcileNotice[];
  skipped: string[];
  moved: { originalStart: Date; start: Date; end: Date }[];
  cancelledOccurrences: Date[];
  seriesMoved: { start: Date; end: Date } | null;
  cancelledMeeting: boolean;
  addedUserIds: string[];
  changedShares: string[];
  externalEventId: string | null;
  organizerId: string;
  recurring: boolean;
  meetingId: string;
  holdMoves: HoldMove[];
};

export type ContinuationInput = Omit<ContinuationSpec, "externalEventId" | "iCalUID" | "googleOrganizerEmail"> & {
  externalEventId: string | null;
  iCalUID: string | null;
  googleOrganizerEmail: string | null;
};

export const meetingSelect = {
  id: true,
  organizerId: true,
  title: true,
  selectedAt: true,
  durationMinutes: true,
  recurrenceRule: true,
  status: true,
  cancelReason: true,
  googleEventOrigin: true,
  externalEventId: true,
  iCalUID: true,
  participantUserIds: true,
  optionalUserIds: true,
  googleAddedUserIds: true,
  googleOrganizerEmail: true,
  googleSnapshot: true,
  googlePushPending: true,
  googleUpdated: true,
  googleEtag: true,
  googleReadFailures: true,
  googleMaybeDeletedAt: true,
  guestEmails: true,
  location: true,
  description: true,
  scopeType: true,
  scopeId: true,
  meetingType: true,
  meetingTypeLabel: true,
  projectId: true,
  notebookId: true,
  attendanceMode: true,
  selfCheckInSince: true,
  isCoreMeeting: true,
  recordPrompt: true,
  meetingUrl: true,
  videoProvider: true,
  ownerCalendarEmail: true,
  organizerCalendarLinkId: true,
  organizerCalendarId: true,
  rooms: { select: { id: true } },
  exceptions: { select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true } },
} satisfies Prisma.ScheduledMeetingSelect;

export type MeetingRow = Prisma.ScheduledMeetingGetPayload<{ select: typeof meetingSelect }>;

const asSnapshot = (v: unknown): Snapshot | null => (v && typeof v === "object" ? (v as Snapshot) : null);

const snapshotObject = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export function optionalSyncedOf(snapshot: unknown): string[] | null {
  const ids = snapshotObject(snapshot).optionalUserIds;
  return Array.isArray(ids) && ids.every((id) => typeof id === "string") ? ids : null;
}

const sameIds = (a: string[], b: string[]) => {
  const x = new Set(a);
  return x.size === new Set(b).size && b.every((id) => x.has(id));
};

export function toPlanMeeting(row: MeetingRow): PlanMeeting {
  return {
    id: row.id,
    organizerId: row.organizerId,
    title: row.title,
    selectedAt: row.selectedAt,
    durationMinutes: row.durationMinutes,
    recurrenceRule: row.recurrenceRule,
    status: row.status,
    cancelReason: row.cancelReason,
    googleEventOrigin: row.googleEventOrigin,
    externalEventId: row.externalEventId,
    iCalUID: row.iCalUID,
    participantUserIds: row.participantUserIds,
    optionalUserIds: row.optionalUserIds,
    googleOptionalSynced: optionalSyncedOf(row.googleSnapshot),
    googleAddedUserIds: row.googleAddedUserIds,
    googleOrganizerEmail: row.googleOrganizerEmail,
    organizerCalendarLinkId: row.organizerCalendarLinkId,
    organizerCalendarId: row.organizerCalendarId,
    googleSnapshot: asSnapshot(row.googleSnapshot),
    googlePushPending: row.googlePushPending,
    exceptions: row.exceptions,
  };
}

export async function loadPlanMeeting(meetingId: string): Promise<PlanMeeting | null> {
  const row = await prisma.scheduledMeeting.findUnique({ where: { id: meetingId }, select: meetingSelect });
  return row ? toPlanMeeting(row) : null;
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

export async function applyGoogleReconcile(args: {
  meetingId: string;
  runId: string;
  read: GoogleReadResult;
  ctx: PlanContext;
  now: Date;
  readStatus: ReadStatus;
}): Promise<AppliedReconcile | null> {
  const { meetingId, runId, read, ctx, now, readStatus } = args;
  return withEvents(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ScheduledMeeting" WHERE "id" = ${meetingId} FOR UPDATE`;
    const row = await tx.scheduledMeeting.findUnique({ where: { id: meetingId }, select: meetingSelect });
    if (!row) return null;
    const plan = planGoogleReconcile(toPlanMeeting(row), read, ctx, now);

    const out: AppliedReconcile = {
      changes: [],
      notices: plan.notices,
      skipped: plan.skipped,
      moved: [],
      cancelledOccurrences: [],
      seriesMoved: null,
      cancelledMeeting: false,
      addedUserIds: [],
      changedShares: [],
      externalEventId: row.externalEventId,
      organizerId: row.organizerId,
      recurring: Boolean(row.recurrenceRule),
      meetingId: row.id,
      holdMoves: [],
    };
    const log = async (kind: string, before: unknown, after: unknown) => {
      out.changes.push({ kind, before, after });
      await tx.googleReconcileLog.create({
        data: {
          scheduledMeetingId: meetingId,
          runId,
          kind,
          before: before as Prisma.InputJsonValue,
          after: after as Prisma.InputJsonValue,
        },
      });
    };

    const rowIds = new Map<string, string>(row.externalEventId ? [[row.externalEventId, row.id]] : []);
    let meetingTouched = false;

    for (const write of plan.writes) {
      const changed = await applyWrite(tx, row, write, { log, now, out, rowIds, runId });
      if (changed && write.kind !== "sync_state") meetingTouched = true;
    }

    await tx.scheduledMeeting.update({
      where: { id: meetingId },
      data: {
        googleReadAt: now,
        googleReadError: readStatus.error,
        googleReadFailures: readStatus.error ? { increment: 1 } : 0,
        ...maybeDeletedUpdate(row.googleMaybeDeletedAt, read.ok, plan.notices.includes("delete_unconfirmed"), now),
      },
    });
    if (meetingTouched) {
      await recordMeetingUpdated(tx, { meetingId, actor: SYSTEM, scope: "all" });
    }
    return out;
  });
}

export async function createContinuationRow(
  tx: EventTx,
  args: {
    parentId: string;
    parent: MeetingRow;
    spec: ContinuationInput;
    cut: Date;
    shiftMs: number;
    parentRule: string | null;
    transferred: boolean;
    fold: boolean;
    now: Date;
    actor: ActorInput;
    overrides?: { location?: string | null; description?: string | null; roomIds?: string[]; meetingUrl?: string | null };
  },
): Promise<{ id: string; holdMove: HoldMove | null }> {
  const { parentId, parent, spec, cut, shiftMs, now, actor } = args;
  const parentData: Prisma.ScheduledMeetingUpdateInput = {};
  if (args.parentRule) parentData.recurrenceRule = args.parentRule;
  if (args.transferred) parentData.externalEventId = null;
  if (args.fold) {
    parentData.status = "Cancelled";
    parentData.cancelReason = "Folded";
  }
  if (Object.keys(parentData).length > 0) await tx.scheduledMeeting.update({ where: { id: parentId }, data: parentData });

  const created = await tx.scheduledMeeting.create({
    data: {
      organizerId: parent.organizerId,
      title: spec.title,
      durationMinutes: spec.durationMinutes,
      location: args.overrides && "location" in args.overrides ? args.overrides.location : parent.location,
      description: args.overrides && "description" in args.overrides ? args.overrides.description : parent.description,
      rooms: { connect: args.overrides?.roomIds ? args.overrides.roomIds.map((id) => ({ id })) : parent.rooms },
      scopeType: parent.scopeType,
      scopeId: parent.scopeId,
      participantUserIds: parent.participantUserIds,
      optionalUserIds: parent.optionalUserIds,
      guestEmails: parent.guestEmails,
      selectedAt: spec.selectedAt,
      externalEventId: spec.externalEventId,
      iCalUID: spec.iCalUID,
      meetingUrl: args.overrides && "meetingUrl" in args.overrides ? args.overrides.meetingUrl : parent.meetingUrl,
      videoProvider: parent.videoProvider,
      status: "Confirmed",
      recurrenceRule: spec.recurrenceRule,
      ownerCalendarEmail: parent.ownerCalendarEmail,
      organizerCalendarLinkId: parent.organizerCalendarLinkId,
      organizerCalendarId: parent.organizerCalendarId,
      googleEventOrigin: parent.googleEventOrigin,
      meetingType: parent.meetingType,
      meetingTypeLabel: parent.meetingTypeLabel,
      projectId: parent.projectId,
      notebookId: parent.notebookId,
      attendanceMode: parent.attendanceMode,
      selfCheckInSince: parent.selfCheckInSince,
      isCoreMeeting: parent.isCoreMeeting,
      recordPrompt: parent.recordPrompt,
      googleOrganizerEmail: spec.googleOrganizerEmail,
      googleAddedUserIds: parent.googleAddedUserIds,
      continuesFromId: parentId,
      googleReadAt: now,
      googleSnapshot:
        parent.googleEventOrigin === "Tracked"
          ? undefined
          : ({ startIso: spec.selectedAt.toISOString(), durationMinutes: spec.durationMinutes, rule: spec.recurrenceRule, title: spec.title } satisfies Snapshot),
    },
    select: { id: true },
  });
  await rekeyOccurrences(parentId, { kind: "move", toMeetingId: created.id, fromKey: cut, shiftMs }, tx);
  await recordMeetingCreated(tx, {
    meetingId: created.id,
    actor,
    source: parent.googleEventOrigin === "Tracked" ? "tracked_external" : "manual",
    recurring: true,
    projectId: parent.projectId,
  });
  const holdMove: HoldMove | null =
    parent.externalEventId && spec.externalEventId && parent.externalEventId !== spec.externalEventId
      ? {
          sourceEventId: parent.externalEventId,
          continuationEventId: spec.externalEventId,
          cut,
          start: spec.selectedAt,
          end: new Date(spec.selectedAt.getTime() + spec.durationMinutes * 60_000),
          recurrenceRule: spec.recurrenceRule,
          title: spec.title,
        }
      : null;
  return { id: created.id, holdMove };
}

type Ctx = {
  log: (kind: string, before: unknown, after: unknown) => Promise<void>;
  now: Date;
  out: AppliedReconcile;
  rowIds: Map<string, string>;
  runId: string;
};

async function applyWrite(tx: EventTx, row: MeetingRow, write: ReconcileWrite, c: Ctx): Promise<boolean> {
  const meetingId = row.id;
  switch (write.kind) {
    case "exception": {
      const key = { scheduledMeetingId_originalStart: { scheduledMeetingId: meetingId, originalStart: write.originalStart } };
      const existing = await tx.meetingException.findUnique({ where: key });
      const next = {
        overrideStart: write.overrideStart,
        overrideDurationMin: write.overrideDurationMin,
        cancelled: write.cancelled,
      };
      if (
        existing &&
        existing.cancelled === next.cancelled &&
        (existing.overrideStart?.getTime() ?? null) === (next.overrideStart?.getTime() ?? null) &&
        existing.overrideDurationMin === next.overrideDurationMin
      ) {
        return false;
      }
      await tx.meetingException.upsert({
        where: key,
        create: { scheduledMeetingId: meetingId, originalStart: write.originalStart, ...next },
        update: next,
      });
      await c.log(
        "exception",
        existing && { originalStart: iso(existing.originalStart), overrideStart: iso(existing.overrideStart), overrideDurationMin: existing.overrideDurationMin, cancelled: existing.cancelled },
        { originalStart: iso(write.originalStart), overrideStart: iso(next.overrideStart), overrideDurationMin: next.overrideDurationMin, cancelled: next.cancelled },
      );
      if (write.cancelled) c.out.cancelledOccurrences.push(write.originalStart);
      else if (write.overrideStart) {
        const start = write.overrideStart;
        c.out.moved.push({ originalStart: write.originalStart, start, end: new Date(start.getTime() + (write.overrideDurationMin ?? row.durationMinutes) * 60_000) });
      }
      if (!row.recurrenceRule && row.selectedAt && write.originalStart.getTime() === row.selectedAt.getTime()) {
        await tx.booking.updateMany({
          where: { scheduledMeetingId: meetingId },
          data: { startTime: write.cancelled ? row.selectedAt : (write.overrideStart ?? row.selectedAt) },
        });
      }
      return true;
    }
    case "clear_exception": {
      const key = { scheduledMeetingId_originalStart: { scheduledMeetingId: meetingId, originalStart: write.originalStart } };
      const existing = await tx.meetingException.findUnique({ where: key });
      if (!existing) return false;
      await tx.meetingException.delete({ where: key });
      await c.log(
        "clear_exception",
        { originalStart: iso(existing.originalStart), overrideStart: iso(existing.overrideStart), overrideDurationMin: existing.overrideDurationMin, cancelled: existing.cancelled },
        null,
      );
      if (!row.recurrenceRule && row.selectedAt && write.originalStart.getTime() === row.selectedAt.getTime()) {
        await tx.booking.updateMany({ where: { scheduledMeetingId: meetingId }, data: { startTime: row.selectedAt } });
      }
      return true;
    }
    case "fields": {
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      const data: Prisma.ScheduledMeetingUpdateInput = {};
      for (const [k, v] of Object.entries(write.data) as [keyof typeof write.data, string][]) {
        if (row[k] === v) continue;
        before[k] = row[k];
        after[k] = v;
        (data as Record<string, unknown>)[k] = v;
      }
      if (Object.keys(data).length === 0) return false;
      await tx.scheduledMeeting.update({ where: { id: meetingId }, data });
      await c.log("fields", before, after);
      return true;
    }
    case "restart_in_place": {
      if (row.selectedAt?.getTime() === write.selectedAt.getTime() && row.recurrenceRule === write.recurrenceRule && row.durationMinutes === write.durationMinutes) {
        return false;
      }
      await tx.scheduledMeeting.update({
        where: { id: meetingId },
        data: { selectedAt: write.selectedAt, durationMinutes: write.durationMinutes, recurrenceRule: write.recurrenceRule },
      });
      await rekeyOccurrences(meetingId, { kind: "shift", ms: write.shiftMs, from: write.from }, tx);
      await c.log(
        "restart_in_place",
        { selectedAt: iso(row.selectedAt), durationMinutes: row.durationMinutes, recurrenceRule: row.recurrenceRule },
        { selectedAt: iso(write.selectedAt), durationMinutes: write.durationMinutes, recurrenceRule: write.recurrenceRule, shiftMs: write.shiftMs, from: iso(write.from) },
      );
      c.out.seriesMoved = { start: write.selectedAt, end: new Date(write.selectedAt.getTime() + write.durationMinutes * 60_000) };
      return true;
    }
    case "continue":
    case "adopt": {
      const parentId = write.kind === "adopt" ? c.rowIds.get(write.parentExternalId) : meetingId;
      if (!parentId) return false;
      const taken = await tx.scheduledMeeting.findFirst({
        where: { externalEventId: write.continuation.externalEventId, status: { not: "Cancelled" }, id: { not: meetingId } },
        select: { id: true },
      });
      if (write.kind === "adopt" && taken) return false;
      const parent = parentId === meetingId ? row : await tx.scheduledMeeting.findUnique({ where: { id: parentId }, select: meetingSelect });
      if (!parent) return false;
      const transferred = write.kind === "continue";

      const spec = write.continuation;
      const created = await createContinuationRow(tx, {
        parentId,
        parent,
        spec,
        cut: write.cut,
        shiftMs: write.shiftMs,
        parentRule: write.parentRule,
        transferred,
        fold: write.kind === "adopt" && write.parentRule === null,
        now: c.now,
        actor: SYSTEM,
      });
      c.rowIds.set(spec.externalEventId, created.id);
      if (transferred) {
        for (const [ext, id] of c.rowIds) if (id === parentId) c.rowIds.delete(ext);
        c.rowIds.set(spec.externalEventId, created.id);
      }
      if (created.holdMove) c.out.holdMoves.push(created.holdMove);
      await c.log(
        write.kind,
        { parentId, recurrenceRule: parent.recurrenceRule, externalEventId: parent.externalEventId },
        { continuationId: created.id, cut: iso(write.cut), parentRule: write.parentRule, shiftMs: write.shiftMs, continuation: { ...spec, selectedAt: iso(spec.selectedAt) } },
      );
      c.out.changedShares.push(parentId, created.id);
      if (transferred) c.out.seriesMoved = { start: spec.selectedAt, end: new Date(spec.selectedAt.getTime() + spec.durationMinutes * 60_000) };
      return true;
    }
    case "fold": {
      const child = await tx.scheduledMeeting.findUnique({
        where: { id: write.childId },
        select: { id: true, status: true, continuesFromId: true, externalEventId: true },
      });
      if (!child || child.status === "Cancelled" || child.continuesFromId !== meetingId) return false;
      if ((await tx.scheduledMeeting.count({ where: { continuesFromId: child.id, status: { not: "Cancelled" } } })) > 0) return false;
      await tx.$queryRaw`SELECT "id" FROM "ScheduledMeeting" WHERE "id" = ${child.id} FOR UPDATE`;
      await rekeyOccurrences(child.id, { kind: "move", toMeetingId: meetingId, fromKey: new Date(0), shiftMs: write.unshiftMs }, tx);
      await tx.scheduledMeeting.update({ where: { id: meetingId }, data: { recurrenceRule: write.parentRule } });
      await tx.scheduledMeeting.update({ where: { id: child.id }, data: { status: "Cancelled", cancelReason: "Folded" } });
      if (child.externalEventId && row.externalEventId && child.externalEventId !== row.externalEventId) {
        c.out.holdMoves.push({
          sourceEventId: child.externalEventId,
          continuationEventId: row.externalEventId,
          cut: new Date(0),
          start: write.start,
          end: write.end,
          recurrenceRule: write.parentRule,
          title: row.title,
        });
      }
      await c.log(
        "fold",
        { childId: child.id, parentRule: row.recurrenceRule },
        { childId: child.id, parentRule: write.parentRule, unshiftMs: write.unshiftMs },
      );
      c.out.changedShares.push(meetingId, child.id);
      return true;
    }
    case "guests": {
      const have = new Set(row.participantUserIds);
      const add = write.add.filter((id) => !have.has(id));
      const remove = write.remove.filter((id) => have.has(id));
      if (add.length === 0 && remove.length === 0) return false;
      const participantUserIds = [...row.participantUserIds.filter((id) => !remove.includes(id)), ...add];
      const googleAddedUserIds = [...new Set([...row.googleAddedUserIds.filter((id) => !remove.includes(id)), ...add])];
      const optionalUserIds = pruneOptional(row.optionalUserIds, participantUserIds, row.organizerId);
      await tx.scheduledMeeting.update({
        where: { id: meetingId },
        data: {
          participantUserIds,
          googleAddedUserIds,
          ...(optionalUserIds.length !== row.optionalUserIds.length ? { optionalUserIds } : {}),
        },
      });
      await withdrawRequestsForRemovedGuests(tx, meetingId, remove);
      await c.log(
        "guests",
        { participantUserIds: row.participantUserIds, googleAddedUserIds: row.googleAddedUserIds },
        { participantUserIds, googleAddedUserIds },
      );
      c.out.addedUserIds.push(...add);
      c.out.changedShares.push(meetingId);
      return true;
    }
    case "optional": {
      const fresh = await tx.scheduledMeeting.findUniqueOrThrow({
        where: { id: meetingId },
        select: { participantUserIds: true, optionalUserIds: true, organizerId: true, googleSnapshot: true },
      });
      const optionalUserIds = pruneOptional(write.optionalUserIds, fresh.participantUserIds, fresh.organizerId);
      const changed = !sameIds(optionalUserIds, fresh.optionalUserIds);
      const synced = optionalSyncedOf(fresh.googleSnapshot);
      if (!changed && synced !== null && sameIds(synced, write.synced)) return false;
      await tx.scheduledMeeting.update({
        where: { id: meetingId },
        data: {
          ...(changed ? { optionalUserIds } : {}),
          googleSnapshot: { ...snapshotObject(fresh.googleSnapshot), optionalUserIds: write.synced } as Prisma.InputJsonValue,
        },
      });
      if (changed || write.conflict) {
        await c.log(
          "optional",
          { optionalUserIds: fresh.optionalUserIds },
          { optionalUserIds, ...(write.conflict ? { conflict: "dali_wins" } : {}) },
        );
      }
      return changed;
    }
    case "cancel": {
      if (row.status === "Cancelled") return false;
      await tx.scheduledMeeting.update({ where: { id: meetingId }, data: { status: "Cancelled", cancelReason: write.reason } });
      if (row.externalEventId) {
        await tx.roomBooking.updateMany({ where: { sourceEventId: row.externalEventId, cancelledAt: null }, data: { cancelledAt: c.now } });
      }
      await recordMeetingCancelled(tx, { meetingId, actor: SYSTEM, scope: "all" });
      await c.log("cancel", { status: row.status, cancelReason: row.cancelReason }, { status: "Cancelled", cancelReason: write.reason });
      c.out.cancelledMeeting = true;
      return true;
    }
    case "reopen": {
      if (row.status !== "Cancelled") return false;
      await tx.scheduledMeeting.update({ where: { id: meetingId }, data: { status: "Confirmed", cancelReason: null } });
      await c.log("reopen", { status: row.status, cancelReason: row.cancelReason }, { status: "Confirmed", cancelReason: null });
      return true;
    }
    case "sync_state": {
      const data: Prisma.ScheduledMeetingUpdateInput = {};
      if (write.snapshot && JSON.stringify(asSnapshot(row.googleSnapshot)) !== JSON.stringify(write.snapshot)) {
        data.googleSnapshot = write.snapshot satisfies Snapshot;
      }
      if (row.googleUpdated !== write.updated) data.googleUpdated = write.updated;
      if (row.googleEtag !== write.etag) data.googleEtag = write.etag;
      if (row.googlePushPending !== write.pushPending) data.googlePushPending = write.pushPending;
      if (Object.keys(data).length === 0) return false;
      await tx.scheduledMeeting.update({ where: { id: meetingId }, data });
      return true;
    }
  }
}
