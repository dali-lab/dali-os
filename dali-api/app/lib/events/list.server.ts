import { prisma } from "~/lib/db.server";
import { serializeEvent, type SerializedEvent } from "./serialize";
import type { EventRow, EventViewer } from "./types";
import { VISIBILITY } from "./visibility.server";
import { eventDef, isEventType } from "./registry";

export const DEFAULT_LIST_LIMIT = 100;
export const MAX_LIST_LIMIT = 500;

export class EventsInputError extends Error {
  status = 400 as const;
}

export type ListEventsArgs = {
  viewer: EventViewer;
  after?: string;
  types?: string[];
  limit?: number;
  request: Request;
};

export type ListEventsResult = { events: SerializedEvent[]; next: string };

function parseCursor(after: string): bigint {
  if (!/^\d+$/.test(after)) throw new EventsInputError("after must be a position from a previous response");
  return BigInt(after);
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_LIST_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) throw new EventsInputError("limit must be a positive integer");
  return Math.min(limit, MAX_LIST_LIMIT);
}

export async function currentPosition(): Promise<string> {
  const max = await prisma.event.aggregate({ _max: { position: true } });
  return (max._max.position ?? 0n).toString();
}

export async function listEvents(args: ListEventsArgs): Promise<ListEventsResult> {
  if (args.after === undefined) return { events: [], next: await currentPosition() };
  const after = parseCursor(args.after);
  const take = clampLimit(args.limit);
  const rows = (await prisma.event.findMany({
    where: {
      position: { gt: after },
      ...(args.types ? { type: { in: args.types } } : {}),
    },
    orderBy: { position: "asc" },
    take,
  })) as EventRow[];

  const memo = new Map<string, Promise<boolean>>();
  const visible = async (row: EventRow): Promise<boolean> => {
    if (!isEventType(row.type)) return false;
    const rule = eventDef(row.type).visibility;
    const check = VISIBILITY[rule];
    if (!check) return false;
    const key = `${rule}|${row.entityType}|${row.entityId}|${row.actorId ?? ""}`;
    let hit = memo.get(key);
    if (!hit) {
      hit = check(row, args.viewer, args.request);
      memo.set(key, hit);
    }
    return hit;
  };

  const events: SerializedEvent[] = [];
  for (const row of rows) {
    if (await visible(row)) events.push(serializeEvent(row));
  }
  const last = rows.at(-1);
  return { events, next: last?.position?.toString() ?? args.after };
}
