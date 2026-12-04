export type EventActor =
  | { kind: "member"; userId: string }
  | { kind: "service"; userId: string }
  | { kind: "system" };

export type ActorInput = EventActor | { user: { id: string } };

export const SYSTEM: EventActor = { kind: "system" };

export const memberActor = (userId: string): EventActor => ({ kind: "member", userId });

export const serviceActor = (userId: string): EventActor => ({ kind: "service", userId });

export function resolveActor(input: ActorInput): EventActor {
  if ("kind" in input) return input;
  return { kind: "member", userId: input.user.id };
}

export function actorUserId(actor: EventActor): string | null {
  return actor.kind === "system" ? null : actor.userId;
}
