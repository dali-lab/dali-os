import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import type { JobContext, JobResult, JobSettingDef } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import { readRecentFailures, writeRecentFailures } from "~/lib/job-failure-memory.server";
import { kickEventDispatch } from "./bus.server";
import type { EventRow } from "./types";

export const DISPATCH_BATCH = 500;

export const EVENTS_DISPATCH_SETTINGS: JobSettingDef[] = [
  { key: "retentionDays", label: "Keep events for", unit: "days", min: 1, max: 365, default: 30 },
];

export type DispatchTx = Prisma.TransactionClient;

export type PrepareFailure = { eventId: string; label: string; error: unknown };

export type FanOut = {
  prepare(events: EventRow[], report: (eventId: string, label: string, error: unknown) => void): Promise<unknown>;
  commit(tx: DispatchTx, events: EventRow[], prepared: unknown): Promise<void>;
  beforePrune?(tx: DispatchTx, cutoff: Date): Promise<void>;
};

let fanOut: FanOut | null = null;

export function registerFanOut(hook: FanOut | null): void {
  fanOut = hook;
}

export async function prepareBatch(): Promise<{
  ids: string[];
  events: EventRow[];
  prepared: unknown;
  failures: PrepareFailure[];
}> {
  const events = (await prisma.event.findMany({
    where: { dispatchedAt: null },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    take: DISPATCH_BATCH,
  })) as EventRow[];
  const failures: PrepareFailure[] = [];
  const prepared =
    fanOut && events.length > 0
      ? await fanOut.prepare(events, (eventId, label, error) => failures.push({ eventId, label, error }))
      : undefined;
  return { ids: events.map((e) => e.id), events, prepared, failures };
}

export async function commitBatch(ids: string[], prepared: unknown): Promise<number> {
  if (ids.length === 0) return 0;
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('events-dispatch'))`;
      const rows = (await tx.event.findMany({
        where: { id: { in: ids }, dispatchedAt: null },
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      })) as EventRow[];
      if (rows.length === 0) return 0;
      const drawn = await tx.$queryRaw<{ n: bigint }[]>`
        SELECT nextval('event_position_seq') AS n FROM generate_series(1, ${rows.length}::int)`;
      const positions = drawn.map((d) => d.n).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      await tx.$executeRaw`
        UPDATE "Event" e
        SET "position" = v.pos::bigint, "dispatchedAt" = now()
        FROM unnest(${rows.map((r) => r.id)}::text[], ${positions.map(String)}::text[]) AS v(id, pos)
        WHERE e.id = v.id`;
      if (fanOut) await fanOut.commit(tx, rows, prepared);
      return rows.length;
    },
    { timeout: 30_000 },
  );
}

export const PRUNE_BATCH = 5_000;
export const PRUNE_INTERVAL_MS = 3_600_000;
const MAX_PRUNE_PASSES = 20;

let lastPruneAt = 0;

export function resetPruneClock(): void {
  lastPruneAt = 0;
}

export async function pruneEvents(now: Date, retentionDays: number): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
  let total = 0;
  for (let pass = 0; pass < MAX_PRUNE_PASSES; pass++) {
    const count = await prisma.$transaction(async (tx) => {
      const batch = await tx.event.findMany({
        where: { dispatchedAt: { not: null }, occurredAt: { lt: cutoff } },
        orderBy: { occurredAt: "asc" },
        select: { id: true, occurredAt: true },
        take: PRUNE_BATCH,
      });
      if (batch.length === 0) return 0;
      const full = batch.length === PRUNE_BATCH;
      const batchCutoff = full ? new Date(batch[batch.length - 1]!.occurredAt.getTime() + 1) : cutoff;
      if (fanOut?.beforePrune) await fanOut.beforePrune(tx, batchCutoff);
      const { count } = await tx.event.deleteMany({ where: { id: { in: batch.map((b) => b.id) } } });
      return count;
    });
    total += count;
    if (count < PRUNE_BATCH) break;
  }
  return total;
}

export const EVENTS_DISPATCH_JOB = "events-dispatch";
export const GIVE_UP_AFTER_MS = 60 * 60_000;
const FAILURE_MEMORY_DAYS = 7;
const MAX_REMEMBERED_EVENTS = 500;

const SOURCE_KEY = (label: string) => `source:${label}`;

// Events must be numbered in order, so a failing event holds back the ones after
// it until the event, or the subscription failing it, has failed for GIVE_UP_AFTER_MS.
function dispatchablePrefix(
  ids: string[],
  failures: PrepareFailure[],
  firstFailedAt: Record<string, string>,
  now: Date,
  record: (label: string, error: unknown) => void,
): { ids: string[]; heldAt: string | null } {
  const stamp = now.toISOString();
  const byEvent = new Map<string, PrepareFailure[]>();
  for (const f of failures) {
    byEvent.set(f.eventId, [...(byEvent.get(f.eventId) ?? []), f]);
    firstFailedAt[f.eventId] ??= stamp;
    firstFailedAt[SOURCE_KEY(f.label)] ??= stamp;
  }
  const expired = (key: string) => now.getTime() - new Date(firstFailedAt[key]).getTime() >= GIVE_UP_AFTER_MS;
  for (const [index, id] of ids.entries()) {
    const failed = byEvent.get(id);
    if (!failed) continue;
    const givingUp = expired(id) || failed.every((f) => expired(SOURCE_KEY(f.label)));
    for (const f of failed) {
      record(givingUp ? `event ${id} ${f.label}, delivery dropped after an hour` : `event ${id} ${f.label}`, f.error);
    }
    if (!givingUp) return { ids: ids.slice(0, index), heldAt: id };
  }
  return { ids, heldAt: null };
}

let memoryMayHaveEntries = true;

export function resetDispatchFailureMemory(): void {
  memoryMayHaveEntries = true;
}

export async function runEventsDispatch({ now, settings, kick }: JobContext): Promise<JobResult> {
  const failures = jobFailures(EVENTS_DISPATCH_JOB);
  const batch = await prepareBatch();
  const useMemory = batch.failures.length > 0 || memoryMayHaveEntries;
  const remembered = useMemory ? await readRecentFailures(EVENTS_DISPATCH_JOB, now, FAILURE_MEMORY_DAYS) : {};
  const before = JSON.stringify(remembered);
  const { ids, heldAt } = dispatchablePrefix(batch.ids, batch.failures, remembered, now, (label, err) =>
    failures.record(label, err),
  );
  const dispatched = await commitBatch(ids, batch.prepared);
  const failingSources = new Set(batch.failures.map((f) => SOURCE_KEY(f.label)));
  for (const id of ids) delete remembered[id];
  for (const key of Object.keys(remembered)) {
    if (key.startsWith("source:") && !failingSources.has(key)) delete remembered[key];
  }
  if (useMemory && JSON.stringify(remembered) !== before) {
    await writeRecentFailures(EVENTS_DISPATCH_JOB, remembered, MAX_REMEMBERED_EVENTS);
  }
  memoryMayHaveEntries = Object.keys(remembered).length > 0;

  let pruned = 0;
  if (!kick && now.getTime() - lastPruneAt >= PRUNE_INTERVAL_MS) {
    pruned = await pruneEvents(now, settings.retentionDays);
    lastPruneAt = now.getTime();
  }
  if (!heldAt && batch.ids.length >= DISPATCH_BATCH) kickEventDispatch();
  const notes = [heldAt ? `waiting on event ${heldAt}` : null, pruned > 0 ? `pruned ${pruned}` : null].filter(Boolean);
  return { items: dispatched, ...failures.result(), note: notes.length > 0 ? notes.join("; ") : undefined };
}
