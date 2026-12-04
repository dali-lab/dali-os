import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEventsTx, type ActorInput, type EventTx } from "~/lib/events/emit.server";

export type MeetingUpdateScope = "all" | "this" | "following" | "fields";
export type MeetingUpdatedField = "record_prompt" | "attendance_mode" | "project" | "rooms";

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
  tx?: Prisma.TransactionClient,
) {
  await withEventsTx(tx as EventTx | undefined, async (db) => {
    await db.scheduledMeeting.update({ where: { id: meetingId }, data });
    await recordMeetingUpdated(db, { meetingId, actor: memberActor(actorUserId), scope: "fields", field });
  });
}
