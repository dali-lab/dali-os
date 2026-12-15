import { emit, memberActor, type EventTx } from "~/lib/events/emit.server";

type Ctx = { actorId: string; request?: Request };

export function emitOfferingUpdated(db: EventTx, args: { offeringId: string; fields: string[] } & Ctx) {
  return emit(db, {
    type: "education.offering.updated",
    entityId: args.offeringId,
    actor: memberActor(args.actorId),
    data: { fields: args.fields },
    request: args.request,
  });
}

export function emitSessionUpdated(
  db: EventTx,
  args: { sessionId: string; offeringId: string; fields: string[] } & Ctx,
) {
  return emit(db, {
    type: "education.session.updated",
    entityId: args.sessionId,
    actor: memberActor(args.actorId),
    data: { offeringId: args.offeringId, fields: args.fields },
    request: args.request,
  });
}
