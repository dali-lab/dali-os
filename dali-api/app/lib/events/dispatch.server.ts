import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import type { JobContext, JobResult, JobSettingDef } from "~/jobs/registry";
import { kickEventDispatch } from "./bus.server";
import type { EventRow } from "./types";

export const DISPATCH_BATCH = 500;

export const EVENTS_DISPATCH_SETTINGS: JobSettingDef[] = [
  { key: "retentionDays", label: "Keep events for", unit: "days", min: 1, max: 365, default: 30 },
];

export type DispatchTx = Prisma.TransactionClient;

export type FanOut = {
  prepare(events: EventRow[]): Promise<unknown>;
  commit(tx: DispatchTx, events: EventRow[], prepared: unknown): Promise<void>;
  beforePrune?(tx: DispatchTx, cutoff: Date): Promise<void>;
};

let fanOut: FanOut | null = null;

export function registerFanOut(hook: FanOut | null): void {
  fanOut = hook;
}

export async function prepareBatch(): Promise<{ ids: string[]; events: EventRow[]; prepared: unknown }> {
  const events = (await prisma.event.findMany({
    where: { dispatchedAt: null },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    take: DISPATCH_BATCH,
  })) as EventRow[];
  const prepared = fanOut && events.length > 0 ? await fanOut.prepare(events) : undefined;
  return { ids: events.map((e) => e.id), events, prepared };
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

export async function runEventsDispatch({ now, settings, kick }: JobContext): Promise<JobResult> {
  const batch = await prepareBatch();
  const dispatched = await commitBatch(batch.ids, batch.prepared);
  let pruned = 0;
  if (!kick && now.getTime() - lastPruneAt >= PRUNE_INTERVAL_MS) {
    pruned = await pruneEvents(now, settings.retentionDays);
    lastPruneAt = now.getTime();
  }
  if (batch.ids.length >= DISPATCH_BATCH) kickEventDispatch();
  return { items: dispatched, note: pruned > 0 ? `pruned ${pruned}` : undefined };
}
