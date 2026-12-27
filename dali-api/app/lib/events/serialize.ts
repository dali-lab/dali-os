import type { EventRow } from "./types";

export type SerializedEvent = {
  id: string;
  type: string;
  occurredAt: string;
  actor: { kind: EventRow["actorKind"]; id: string | null };
  entity: { type: string; id: string };
  data: unknown;
  position: string | null;
  version: 1;
};

export function serializeEvent(row: EventRow): SerializedEvent {
  return {
    id: row.id,
    type: row.type,
    occurredAt: row.occurredAt.toISOString(),
    actor: { kind: row.actorKind, id: row.actorId },
    entity: { type: row.entityType, id: row.entityId },
    data: row.data,
    position: row.position === null ? null : row.position.toString(),
    version: 1,
  };
}
