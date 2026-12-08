import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("../registry", async (orig) => {
  const actual = await orig<typeof import("../registry")>();
  const EVENTS = {
    ...actual.EVENTS,
    "test.audited": {
      label: "Test audited",
      area: "misc",
      entity: "Thing",
      data: z.object({ n: z.number() }),
      visibility: "owner-only",
      audit: { action: "role.change" },
    },
  };
  return {
    ...actual,
    EVENTS,
    isEventType: (t: string) => Object.hasOwn(EVENTS, t),
    eventDef: (t: keyof typeof EVENTS) => EVENTS[t],
  };
});

import { prisma } from "~/lib/db.server";
import { PRUNE_BATCH, resetPruneClock, runEventsDispatch } from "../dispatch.server";
import { emit, emitMany, memberActor, SYSTEM, withEvents } from "../emit.server";
import { listEvents } from "../list.server";

const status = { from: "Todo", to: "Done", projectId: "p1" };
const task = (entityId: string) => ({
  type: "task.status.changed" as const,
  entityId,
  actor: memberActor("u1"),
  data: status,
});
const audited = (n: number) => ({ type: "test.audited" as never, entityId: "x1", actor: SYSTEM, data: { n } as never });
const settings = { retentionDays: 30 };
const dispatch = (now = new Date()) => runEventsDispatch({ now, lastSuccessAt: null, settings });

beforeEach(() => resetPruneClock());

describe("withEvents", () => {
  it("commits the event with the write", async () => {
    await withEvents(async (tx) => {
      await tx.scheduledJob.create({ data: { name: "probe", intervalMinutes: 1 } });
      await emit(tx, task("t1"));
    });
    expect(await prisma.scheduledJob.count({ where: { name: "probe" } })).toBe(1);
    const rows = await prisma.event.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: "task.status.changed", entityType: "Task", entityId: "t1", actorId: "u1", actorKind: "member", position: null, dispatchedAt: null });
    expect(rows[0]!.data).toEqual(status);
  });

  it("rolls the event back with the write", async () => {
    await expect(
      withEvents(async (tx) => {
        await tx.scheduledJob.create({ data: { name: "probe", intervalMinutes: 1 } });
        await emit(tx, task("t1"));
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect(await prisma.scheduledJob.count({ where: { name: "probe" } })).toBe(0);
    expect(await prisma.event.count()).toBe(0);
  });

  it("writes the audit row in the same transaction", async () => {
    await withEvents(async (tx) => emit(tx, { ...audited(3), actor: memberActor("u7"), auditMetadata: { why: "test" } }));
    const audit = await prisma.auditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "role.change", userId: "u7", targetId: "x1", metadata: { n: 3, why: "test" } });
    expect(await prisma.event.count()).toBe(1);
  });

  it("rolls back the write and the event when the audit row fails", async () => {
    await expect(
      withEvents(async (tx) => {
        await tx.scheduledJob.create({ data: { name: "probe", intervalMinutes: 1 } });
        await emit(tx, { ...audited(1), auditMetadata: { bad: "\u0000" } });
      }),
    ).rejects.toThrow();
    expect(await prisma.scheduledJob.count({ where: { name: "probe" } })).toBe(0);
    expect(await prisma.event.count()).toBe(0);
    expect(await prisma.auditLog.count()).toBe(0);
  });

  it("writes a bulk emit and its audit rows together", async () => {
    await withEvents(async (tx) => emitMany(tx, [task("a"), task("b"), audited(1)]));
    expect(await prisma.event.count()).toBe(3);
    expect(await prisma.auditLog.count()).toBe(1);
  });
});

describe("events-dispatch", () => {
  async function seed(count: number) {
    const base = Date.parse("2026-12-01T00:00:00Z");
    await prisma.event.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        id: `e${String(i).padStart(3, "0")}`,
        type: "task.status.changed",
        entityType: "Task",
        entityId: `t${i}`,
        actorKind: "member" as const,
        actorId: "u1",
        data: status,
        occurredAt: new Date(base + (count - i) * 1000),
      })),
    });
  }

  it("numbers events from the sequence in occurredAt order and marks them dispatched", async () => {
    await seed(5);
    expect((await dispatch()).items).toBe(5);
    const rows = await prisma.event.findMany({ orderBy: { occurredAt: "asc" } });
    const positions = rows.map((r) => r.position!);
    expect(positions.every((p) => p !== null)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => (a < b ? -1 : 1)));
    expect(new Set(positions).size).toBe(5);
    expect(rows.every((r) => r.dispatchedAt !== null)).toBe(true);
  });

  it("never reassigns a position on a later run", async () => {
    await seed(3);
    await dispatch();
    const first = await prisma.event.findMany({ orderBy: { id: "asc" } });
    expect((await dispatch()).items).toBe(0);
    expect(await prisma.event.findMany({ orderBy: { id: "asc" } })).toEqual(first);
  });

  it("gives later events higher positions than earlier runs", async () => {
    await seed(2);
    await dispatch();
    await withEvents(async (tx) => emit(tx, task("late")));
    await dispatch();
    const late = await prisma.event.findFirstOrThrow({ where: { entityId: "late" } });
    const max = await prisma.event.findFirstOrThrow({ where: { entityId: { not: "late" } }, orderBy: { position: "desc" } });
    expect(late.position! > max.position!).toBe(true);
  });

  it("assigns each position once when two runs overlap", async () => {
    await seed(40);
    const runs = await Promise.all([dispatch(), dispatch(), dispatch()]);
    expect(runs.reduce((n, r) => n + (r.items ?? 0), 0)).toBe(40);
    const rows = await prisma.event.findMany({ orderBy: { occurredAt: "asc" } });
    const positions = rows.map((r) => r.position!);
    expect(new Set(positions).size).toBe(40);
    expect(positions).toEqual([...positions].sort((a, b) => (a < b ? -1 : 1)));
  });

  it("prunes dispatched events past retention and keeps the rest", async () => {
    const now = new Date("2026-12-04T00:00:00Z");
    const day = 86_400_000;
    const mk = (id: string, ageDays: number, dispatched: boolean) => ({
      id, type: "task.status.changed", entityType: "Task", entityId: id, actorKind: "system" as const, data: status,
      occurredAt: new Date(now.getTime() - ageDays * day),
      ...(dispatched ? { dispatchedAt: new Date(now.getTime() - ageDays * day), position: BigInt(ageDays) } : {}),
    });
    await prisma.event.createMany({
      data: [mk("old", 40, true), mk("recent", 5, true), mk("old-undispatched", 40, false)],
    });
    await dispatch(now);
    const ids = (await prisma.event.findMany()).map((e) => e.id).sort();
    expect(ids).toEqual(["recent"]);
  });
});

describe("retention", () => {
  const now = new Date("2026-12-04T00:00:00Z");
  const old = (i: number) => ({
    id: `old${i}`, type: "task.status.changed", entityType: "Task", entityId: `t${i}`, actorKind: "system" as const, data: status,
    occurredAt: new Date(now.getTime() - 40 * 86_400_000 + i), dispatchedAt: new Date(0),
  });

  it("deletes more than one batch of old events in a run", async () => {
    await prisma.event.createMany({ data: Array.from({ length: PRUNE_BATCH + 100 }, (_, i) => old(i)) });
    const out = await dispatch(now);
    expect(out.note).toBe(`pruned ${PRUNE_BATCH + 100}`);
    expect(await prisma.event.count()).toBe(0);
  });

  it("does not prune on a kick run", async () => {
    await prisma.event.createMany({ data: [old(1)] });
    await runEventsDispatch({ now, lastSuccessAt: null, settings, kick: true });
    expect(await prisma.event.count()).toBe(1);
  });

  it("prunes again only after an hour", async () => {
    await dispatch(now);
    await prisma.event.createMany({ data: [old(1)] });
    await dispatch(new Date(now.getTime() + 30 * 60_000));
    expect(await prisma.event.count()).toBe(1);
    await dispatch(new Date(now.getTime() + 61 * 60_000));
    expect(await prisma.event.count()).toBe(0);
  });
});

describe("event table", () => {
  it("stamps occurredAt from the database clock", async () => {
    await prisma.$executeRaw`
      INSERT INTO "Event" (id, type, "entityType", "entityId", "actorKind") VALUES ('db-clock', 'x', 'Task', 't', 'system')`;
    const [{ diff }] = await prisma.$queryRaw<{ diff: number }[]>`
      SELECT abs(extract(epoch FROM (now() - "occurredAt"))) AS diff FROM "Event" LIMIT 1`;
    expect(Number(diff)).toBeLessThan(5);
  });

  it("ties the position sequence to the column and indexes the prune scan", async () => {
    const [owner] = await prisma.$queryRaw<{ t: string; c: string }[]>`
      SELECT d.refobjid::regclass::text AS t, a.attname AS c
      FROM pg_depend d JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
      WHERE d.objid = 'event_position_seq'::regclass AND d.deptype = 'a'`;
    expect(owner).toEqual({ t: '"Event"', c: "position" });
    const idx = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE tablename = 'Event' AND indexname = 'Event_occurredAt_dispatched_idx'`;
    expect(idx[0]?.indexdef).toContain('WHERE ("dispatchedAt" IS NOT NULL)');
  });
});

describe("listEvents", () => {
  it("pages only dispatched events and hands back a resumable cursor", async () => {
    await withEvents(async (tx) => emit(tx, { ...audited(1), actor: memberActor("u1") }));
    await dispatch();
    const request = new Request("http://x");
    const start = await listEvents({ viewer: { userId: "u1" }, request });
    expect(start.events).toEqual([]);
    expect(start.next).toBe((await prisma.event.findFirstOrThrow()).position!.toString());
    await withEvents(async (tx) => emit(tx, { ...audited(2), actor: memberActor("u1") }));
    expect((await listEvents({ viewer: { userId: "u1" }, request, after: start.next })).events).toEqual([]);
    await dispatch();
    const page = await listEvents({ viewer: { userId: "u1" }, request, after: start.next });
    expect(page.events.map((e) => e.data)).toEqual([{ n: 2 }]);
    expect(BigInt(page.next) > BigInt(start.next)).toBe(true);
    expect((await listEvents({ viewer: { userId: "u2" }, request, after: "0" })).events).toEqual([]);
  });
});
