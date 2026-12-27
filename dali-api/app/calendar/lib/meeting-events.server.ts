import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEventsTx, type ActorInput, type EventTx } from "~/lib/events/emit.server";

export type MeetingUpdateScope = "all" | "this" | "following" | "fields";
export type MeetingUpdatedField = "record_prompt" | "attendance_mode" | "project" | "rooms" | "video_link";

export function recordMeetingCreated(
  tx: EventTx,
  args: {
    meetingId: string;
    actor: ActorInput;
    source: "manual" | "booking" | "partner" | "tracked_external";
    recurring: boolean;
    projectId: string | null;
  },
) {
  return emit(tx, {
    type: "meeting.created",
    entityId: args.meetingId,
    actor: args.actor,
    data: { source: args.source, recurring: args.recurring, projectId: args.projectId },
  });
}

export function recordMeetingCancelled(
  tx: EventTx,
  args: { meetingId: string; actor: ActorInput; scope: "all" | "this" | "following" },
) {
  return emit(tx, {
    type: "meeting.cancelled",
    entityId: args.meetingId,
    actor: args.actor,
    data: { scope: args.scope },
  });
}

export function recordMeetingUpdated(
  tx: EventTx,
  args: {
    meetingId: string;
    actor: ActorInput;
    scope: MeetingUpdateScope;
    field?: MeetingUpdatedField;
    request?: Request;
  },
) {
  return emit(tx, {
    type: "meeting.updated",
    entityId: args.meetingId,
    actor: args.actor,
    data: { scope: args.scope, field: args.field ?? null },
    request: args.request,
  });
}

export async function patchScheduledMeeting(
  meetingId: string,
  data: Prisma.ScheduledMeetingUncheckedUpdateInput,
  field: MeetingUpdatedField,
  actorUserId: string,
  tx?: EventTx,
) {
  await withEventsTx(tx, async (db) => {
    await db.scheduledMeeting.update({ where: { id: meetingId }, data });
    await recordMeetingUpdated(db, { meetingId, actor: memberActor(actorUserId), scope: "fields", field });
  });
}

export function recordNoteAttached(
  tx: EventTx,
  args: { meetingId: string; pageId: string; occurrenceStart: Date; actorId: string },
) {
  return emit(tx, {
    type: "meeting.note_attached",
    entityId: args.meetingId,
    actor: memberActor(args.actorId),
    data: { pageId: args.pageId, occurrenceStart: args.occurrenceStart.toISOString() },
  });
}

export function recordNoteDetached(tx: EventTx, args: { meetingId: string; pageId: string; actorId: string }) {
  return emit(tx, {
    type: "meeting.note_detached",
    entityId: args.meetingId,
    actor: memberActor(args.actorId),
    data: { pageId: args.pageId },
  });
}

export function recordWhiteboardAttached(tx: EventTx, args: { meetingId: string; pageId: string; actorId: string }) {
  return emit(tx, {
    type: "meeting.whiteboard_attached",
    entityId: args.meetingId,
    actor: memberActor(args.actorId),
    data: { pageId: args.pageId },
  });
}

export function recordSeriesNotebookSet(
  tx: EventTx,
  args: { meetingId: string; notebookId: string | null; scope: "future" | "all"; actorId: string },
) {
  return emit(tx, {
    type: "meeting.series_notebook_set",
    entityId: args.meetingId,
    actor: memberActor(args.actorId),
    data: { notebookId: args.notebookId, scope: args.scope },
  });
}
