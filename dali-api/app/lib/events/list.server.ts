import { prisma } from "~/lib/db.server";
import { serializeEvent, type SerializedEvent } from "./serialize";
import type { EventRow, EventViewer } from "./types";
import { REDACTION, VISIBILITY } from "./visibility.server";
import { eventDef, isEventType } from "./registry";
import { visibilityCacheKey } from "./visibility-keys";

export const DEFAULT_LIST_LIMIT = 100;
export const MAX_LIST_LIMIT = 500;
export const VISIBILITY_CONCURRENCY = 16;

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

export type ListEventsResult = {
  events: SerializedEvent[];
  next: string;
  /** Present and true when `after` is older than the oldest retained event: events were pruned between the cursor and the first one returned. */
  gap?: true;
};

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

async function mapBounded<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export async function listEvents(args: ListEventsArgs): Promise<ListEventsResult> {
  if (args.after === undefined) return { events: [], next: await currentPosition() };
  const after = parseCursor(args.after);
  const take = clampLimit(args.limit);
  const [rows, oldest] = await Promise.all([
    prisma.event.findMany({
      where: {
        position: { gt: after },
        ...(args.types ? { type: { in: args.types } } : {}),
      },
      orderBy: { position: "asc" },
      take,
    }) as Promise<EventRow[]>,
    prisma.event.aggregate({ _min: { position: true } }),
  ]);
  const oldestPosition = oldest?._min?.position ?? null;
  const gap = oldestPosition !== null && after + 1n < oldestPosition;

  const memo = new Map<string, Promise<boolean>>();
  const check = async (row: EventRow): Promise<boolean> => {
    if (!isEventType(row.type)) return false;
    const rule = eventDef(row.type).visibility;
    const fn = VISIBILITY[rule];
    if (!fn) return false;
    const key = visibilityCacheKey(rule, fn, row);
    let hit = memo.get(key);
    if (!hit) {
      hit = Promise.resolve().then(() => fn(row, args.viewer, args.request)).catch((err) => {
        console.error(`[events] visibility rule "${rule}" failed for event ${row.id}:`, err);
        return false;
      });
      memo.set(key, hit);
    }
    return hit;
  };

  const verdicts = await mapBounded(rows, VISIBILITY_CONCURRENCY, check);
  const redact = async (row: EventRow): Promise<EventRow | null> => {
    if (!isEventType(row.type)) return null;
    const rule = eventDef(row.type).visibility;
    const fn = REDACTION[rule];
    if (!fn) return row;
    try {
      return await fn(row, args.viewer, args.request);
    } catch (err) {
      console.error(`[events] redaction for rule "${rule}" failed for event ${row.id}:`, err);
      return null;
    }
  };
  const shown = await mapBounded(rows.filter((_, i) => verdicts[i]), VISIBILITY_CONCURRENCY, redact);
  const events = shown.filter((row) => row !== null).map(serializeEvent);
  const last = rows.at(-1);
  return { events, next: last?.position?.toString() ?? args.after, ...(gap ? { gap: true as const } : {}) };
}
