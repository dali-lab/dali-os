import { prisma } from "~/lib/db.server";
import { memberActor, withEvents } from "~/lib/events/emit.server";
import {
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  patchGoogleCalendarEvent,
  type GoogleAttendee,
} from "~/calendar/lib/google-calendar.server";
import {
  CONTINUATION_CUT_KEY,
  CONTINUES_FROM_KEY,
  readEventForLink,
  type GoogleEventView,
} from "~/calendar/lib/google-event-reads.server";
import { createContinuationRow, meetingSelect } from "~/calendar/lib/google-reconcile-apply.server";
import { moveHoldsAfterCommit, type HoldMove } from "~/rooms/lib/continuation-holds.server";
import { syncMeetingShares } from "~/calendar/lib/meeting-shares.server";
import type { ContinuationSpec } from "~/calendar/lib/google-reconcile-plan";
import { reconcileMeeting } from "~/calendar/lib/google-reconcile.server";
import { googleAttendeesFor } from "~/calendar/lib/meeting-invites.server";
import { followingRule, rruleWithUntil } from "~/calendar/lib/meeting-occurrences";
import { trackedBlockedMessage, trackedEditAccess } from "~/calendar/lib/tracked-edit.server";
import type { UpdateScheduledMeetingInput } from "~/calendar/lib/scheduled-meeting.server";

export const CONTINUATION_NEEDS_ORGANIZER =
  "Only the organizer can change this and following events. One occurrence or the whole series can still be changed here.";

type Failure = { ok: false; error: string; status: number };

export type TrackedUpdateMeeting = {
  id: string;
  organizerId: string;
  title: string;
  participantUserIds: string[];
  selectedAt: Date | null;
  createdAt: Date;
  durationMinutes: number;
  externalEventId: string | null;
  iCalUID: string | null;
  organizerCalendarId: string | null;
  googleOrganizerEmail: string | null;
  recurrenceRule: string | null;
  location: string | null;
  description: string | null;
};

type Editor = { linkId: string; calendarId: string };

const refusedStatus = (err: unknown): number | null => {
  const m = err instanceof Error ? /\((\d{3})\)/.exec(err.message) : null;
  return m ? Number(m[1]) : null;
};

async function googleFailure(meeting: TrackedUpdateMeeting, err: unknown): Promise<Failure> {
  const status = refusedStatus(err);
  if (status === 403 || status === 404 || status === 410) {
    return { ok: false, error: await trackedBlockedMessage(meeting), status: 409 };
  }
  console.error(`meeting ${meeting.id}: tracked Google write failed`, err);
  return { ok: false, error: "Couldn't save to Google Calendar. Try again.", status: 502 };
}

async function openEditor(
  meeting: TrackedUpdateMeeting,
  actorUserId: string,
): Promise<{ ok: true; editor: Editor; event: GoogleEventView } | Failure> {
  const access = await trackedEditAccess(meeting.id, actorUserId);
  if (!access.editable) return { ok: false, error: access.message, status: 409 };
  try {
    const event = await readEventForLink({
      linkId: access.linkId,
      calendarId: access.calendarId,
      eventId: access.stored ? meeting.externalEventId : null,
      iCalUID: meeting.iCalUID,
    });
    return { ok: true, editor: { linkId: access.linkId, calendarId: access.calendarId }, event };
  } catch (err) {
    return googleFailure(meeting, err);
  }
}

async function reconcileAfterWrite(...meetingIds: string[]) {
  for (const meetingId of meetingIds) {
    try {
      await reconcileMeeting(meetingId);
    } catch (err) {
      console.error(`meeting ${meetingId}: reconcile after tracked write failed`, err);
    }
  }
}

async function recordContinuation(args: {
  meeting: TrackedUpdateMeeting;
  actorUserId: string;
  spec: ContinuationSpec;
  cut: Date;
  shiftMs: number;
  parentRule: string;
  overrides: { location?: string | null; description?: string | null; roomIds?: string[] };
}): Promise<string | null> {
  const { meeting, spec } = args;
  let holdMove: HoldMove | null = null;
  const live = () =>
    prisma.scheduledMeeting.findFirst({
      where: { externalEventId: spec.externalEventId, status: { not: "Cancelled" } },
      select: { id: true },
    });
  try {
    return await withEvents(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "ScheduledMeeting" WHERE "id" = ${meeting.id} FOR UPDATE`;
      const taken = await tx.scheduledMeeting.findFirst({
        where: { externalEventId: spec.externalEventId, status: { not: "Cancelled" } },
        select: { id: true },
      });
      if (taken) return taken.id;
      const parent = await tx.scheduledMeeting.findUnique({ where: { id: meeting.id }, select: meetingSelect });
      if (!parent) return null;
      const created = await createContinuationRow(tx, {
        parentId: meeting.id,
        parent,
        spec,
        cut: args.cut,
        shiftMs: args.shiftMs,
        parentRule: args.parentRule,
        transferred: false,
        fold: false,
        now: new Date(),
        actor: memberActor(args.actorUserId),
        overrides: args.overrides,
      });
      holdMove = created.holdMove;
      return created.id;
    }).then(async (id) => {
      await moveHoldsAfterCommit([holdMove]);
      return id;
    });
  } catch (err) {
    const winner = await live().catch(() => null);
    if (winner) return winner.id;
    console.error(`meeting ${meeting.id}: continuation row for ${spec.externalEventId} not saved; reconcile will adopt it`, err);
    return null;
  }
}

async function mergedAttendees(
  meeting: TrackedUpdateMeeting,
  event: GoogleEventView,
  participantUserIds: string[],
  guestEmails: string[],
  optionalUserIds: string[],
): Promise<GoogleAttendee[] | undefined> {
  if (event.attendeeEmails === null) return undefined;
  const current = new Set(event.attendeeEmails);
  const googleOptional = new Set(event.optionalAttendeeEmails ?? []);
  const desired = await googleAttendeesFor(participantUserIds, guestEmails, optionalUserIds);
  const desiredByEmail = new Map(desired.map((a) => [a.email.toLowerCase(), a]));
  const removedIds = meeting.participantUserIds.filter(
    (id) => !participantUserIds.includes(id) && id !== meeting.organizerId,
  );
  const removed = new Set(
    (removedIds.length > 0 ? await googleAttendeesFor(removedIds, []) : []).map((a) => a.email.toLowerCase()),
  );
  const added = desired.filter((a) => !current.has(a.email.toLowerCase()));
  const kept = event.attendeeEmails
    .filter((e) => !removed.has(e))
    .map((email): GoogleAttendee => {
      const want = desiredByEmail.get(email);
      const optional = want ? want.optional === true : googleOptional.has(email);
      return optional ? { email, optional: true } : { email };
    });
  const optionalChanged = kept.some((a) => (a.optional === true) !== googleOptional.has(a.email));
  if (added.length === 0 && removed.size === 0 && !optionalChanged) return undefined;
  return [...kept, ...added];
}

export async function updateTrackedMeeting(opts: {
  meeting: TrackedUpdateMeeting;
  actorUserId: string;
  input: UpdateScheduledMeetingInput;
  editScope: "this" | "following" | "all";
  participantUserIds: string[];
  guestEmails: string[];
  optionalUserIds: string[];
}): Promise<{ ok: true } | Failure> {
  const { meeting, actorUserId, input, editScope } = opts;
  const opened = await openEditor(meeting, actorUserId);
  if (!opened.ok) return opened;
  const { editor, event } = opened;
  const startDate = input.startTime ? new Date(input.startTime) : null;
  const durationMs = input.durationMinutes * 60_000;
  const timeZone = event.timeZone ?? undefined;
  const location = input.location?.trim();
  const description = input.description?.trim();
  const base = { linkId: editor.linkId, calendarId: editor.calendarId, sendUpdates: "all" as const };

  if (editScope === "this") {
    if (!input.occurrenceEventId) {
      return { ok: false, error: "occurrenceEventId is required for scope=this", status: 400 };
    }
    try {
      await patchGoogleCalendarEvent({
        ...base,
        eventId: input.occurrenceEventId,
        summary: input.title,
        ...(startDate
          ? { startIso: startDate.toISOString(), endIso: new Date(startDate.getTime() + durationMs).toISOString(), timeZone }
          : {}),
        ...(location !== undefined ? { location } : {}),
        ...(description !== undefined ? { description } : {}),
      });
    } catch (err) {
      return googleFailure(meeting, err);
    }
  } else if (editScope === "following") {
    if (!input.occurrenceStart) {
      return { ok: false, error: "occurrenceStart is required for scope=following", status: 400 };
    }
    const onOrganizerCalendar =
      event.organizerSelf || editor.calendarId !== "primary" || event.organizerEmail === null;
    if (!onOrganizerCalendar) {
      return { ok: false, error: CONTINUATION_NEEDS_ORGANIZER, status: 409 };
    }
    const cut = new Date(input.occurrenceStart);
    const truncated = rruleWithUntil(meeting.recurrenceRule!, new Date(cut.getTime() - 1000));
    const continued = followingRule(meeting.recurrenceRule!, meeting.selectedAt ?? meeting.createdAt, cut);
    if (!truncated || !continued) {
      return { ok: false, error: "This meeting's repeat rule can't be split", status: 400 };
    }
    const moved = await prisma.meetingException.findUnique({
      where: { scheduledMeetingId_originalStart: { scheduledMeetingId: meeting.id, originalStart: cut } },
      select: { overrideStart: true },
    });
    const shownAt = moved?.overrideStart ?? cut;
    const newStart = new Date(cut.getTime() + (startDate ? startDate.getTime() - shownAt.getTime() : 0));
    const attendees =
      (await mergedAttendees(meeting, event, opts.participantUserIds, opts.guestEmails, opts.optionalUserIds)) ??
      (event.attendeeEmails ?? []).map((email) => ({ email }));
    try {
      await patchGoogleCalendarEvent({ ...base, eventId: event.id, recurrenceRule: truncated });
    } catch (err) {
      return googleFailure(meeting, err);
    }
    let created: { eventId: string; iCalUID: string | null };
    try {
      created = await createGoogleCalendarEvent({
        linkId: editor.linkId,
        calendarId: editor.calendarId,
        summary: input.title,
        location: location ?? meeting.location ?? undefined,
        description: description ?? meeting.description ?? undefined,
        startIso: newStart.toISOString(),
        endIso: new Date(newStart.getTime() + durationMs).toISOString(),
        recurrenceRule: continued,
        timeZone,
        attendees,
        sendUpdates: "all",
        privateProperties: {
          [CONTINUES_FROM_KEY]: meeting.externalEventId!,
          [CONTINUATION_CUT_KEY]: cut.toISOString(),
        },
      });
    } catch (err) {
      await patchGoogleCalendarEvent({ ...base, eventId: event.id, recurrenceRule: meeting.recurrenceRule }).catch(() => {});
      return googleFailure(meeting, err);
    }
    const continuationId = await recordContinuation({
      meeting,
      actorUserId,
      cut,
      shiftMs: newStart.getTime() - cut.getTime(),
      parentRule: truncated,
      spec: {
        externalEventId: created.eventId,
        iCalUID: created.iCalUID,
        selectedAt: newStart,
        durationMinutes: input.durationMinutes,
        recurrenceRule: continued,
        title: input.title,
        googleOrganizerEmail: event.organizerEmail,
      },
      overrides: {
        ...(location !== undefined ? { location: location || null } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
        ...(input.roomIds !== undefined ? { roomIds: input.roomIds } : {}),
      },
    });
    if (continuationId) await Promise.all([syncMeetingShares(meeting.id), syncMeetingShares(continuationId)]);
    await reconcileAfterWrite(meeting.id, ...(continuationId ? [continuationId] : []));
    return { ok: true };
  } else {
    const anchor = input.occurrenceStart ? new Date(input.occurrenceStart) : meeting.selectedAt;
    let seriesStart = startDate;
    if (startDate && meeting.selectedAt && meeting.recurrenceRule && anchor) {
      const moved = await prisma.meetingException.findUnique({
        where: { scheduledMeetingId_originalStart: { scheduledMeetingId: meeting.id, originalStart: anchor } },
        select: { overrideStart: true },
      });
      seriesStart = new Date(meeting.selectedAt.getTime() + (startDate.getTime() - (moved?.overrideStart ?? anchor).getTime()));
    }
    const timeChanged =
      seriesStart !== null &&
      (seriesStart.getTime() !== meeting.selectedAt?.getTime() || input.durationMinutes !== meeting.durationMinutes);
    const ruleChanged = input.recurrenceRule !== undefined && input.recurrenceRule !== meeting.recurrenceRule;
    const attendees = await mergedAttendees(
      meeting,
      event,
      opts.participantUserIds,
      opts.guestEmails,
      opts.optionalUserIds,
    );
    try {
      await patchGoogleCalendarEvent({
        ...base,
        eventId: event.id,
        ...(input.title !== meeting.title ? { summary: input.title } : {}),
        ...(timeChanged
          ? { startIso: seriesStart!.toISOString(), endIso: new Date(seriesStart!.getTime() + durationMs).toISOString(), timeZone }
          : {}),
        ...(location !== undefined && location !== (event.location ?? "") ? { location } : {}),
        ...(description !== undefined && description !== (event.description ?? "") ? { description } : {}),
        ...(ruleChanged ? { recurrenceRule: input.recurrenceRule } : {}),
        ...(attendees ? { attendees } : {}),
      });
    } catch (err) {
      return googleFailure(meeting, err);
    }
    await prisma.scheduledMeeting.update({
      where: { id: meeting.id },
      data: {
        ...(location !== undefined ? { location: location || null } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
        ...(input.roomIds !== undefined ? { rooms: { set: input.roomIds.map((id) => ({ id })) } } : {}),
        ...(input.optionalUserIds !== undefined ? { optionalUserIds: opts.optionalUserIds } : {}),
      },
    });
  }

  await reconcileAfterWrite(meeting.id);
  return { ok: true };
}

export async function cancelTrackedMeeting(opts: {
  meeting: TrackedUpdateMeeting;
  actorUserId: string;
  scope: "this" | "following" | "all";
  occurrenceStart?: string;
  occurrenceEventId?: string;
  sendUpdates?: "all" | "none";
}): Promise<{ ok: true } | Failure> {
  const { meeting, actorUserId, scope } = opts;
  if (scope === "this" && !opts.occurrenceEventId) {
    return { ok: false, error: "occurrenceEventId is required for scope=this", status: 400 };
  }
  if (scope === "following" && !opts.occurrenceStart) {
    return { ok: false, error: "occurrenceStart is required for scope=following", status: 400 };
  }
  const opened = await openEditor(meeting, actorUserId);
  if (!opened.ok) return opened;
  const { editor, event } = opened;
  const base = { linkId: editor.linkId, calendarId: editor.calendarId, sendUpdates: opts.sendUpdates };
  try {
    if (scope === "this") {
      await deleteGoogleCalendarEvent({ ...base, eventId: opts.occurrenceEventId! });
    } else if (scope === "following") {
      const truncated = rruleWithUntil(meeting.recurrenceRule!, new Date(new Date(opts.occurrenceStart!).getTime() - 1000));
      if (!truncated) return { ok: false, error: "This meeting's repeat rule can't be split", status: 400 };
      await patchGoogleCalendarEvent({ ...base, eventId: event.id, recurrenceRule: truncated });
    } else {
      await deleteGoogleCalendarEvent({ ...base, eventId: event.id });
    }
  } catch (err) {
    return googleFailure(meeting, err);
  }
  await reconcileAfterWrite(meeting.id);
  return { ok: true };
}
