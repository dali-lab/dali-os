import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    event: { findMany: vi.fn(), deleteMany: vi.fn() },
  };
  return {
    tx,
    findMany: vi.fn(),
    transaction: vi.fn(),
    kick: vi.fn(),
    readMemory: vi.fn(),
    writeMemory: vi.fn(),
  };
});

vi.mock("~/lib/db.server", () => ({ prisma: { event: { findMany: h.findMany }, $transaction: h.transaction } }));
vi.mock("../bus.server", () => ({ kickEventDispatch: h.kick }));
vi.mock("~/lib/job-failure-memory.server", () => ({ readRecentFailures: h.readMemory, writeRecentFailures: h.writeMemory }));

import {
  commitBatch,
  DISPATCH_BATCH,
  EVENTS_DISPATCH_JOB,
  EVENTS_DISPATCH_SETTINGS,
  GIVE_UP_AFTER_MS,
  prepareBatch,
  PRUNE_BATCH,
  pruneEvents,
  resetPruneClock,
  registerFanOut,
  resetDispatchFailureMemory,
  runEventsDispatch,
} from "../dispatch.server";

const ev = (id: string) => ({ id, type: "x", occurredAt: new Date(0) });
const NOW = new Date("2026-12-04T00:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  registerFanOut(null);
  resetPruneClock();
  resetDispatchFailureMemory();
  h.transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(h.tx));
  h.tx.$executeRaw.mockResolvedValue(1);
  h.tx.event.findMany.mockResolvedValue([]);
  h.tx.event.deleteMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => ({
    count: where.id.in.length,
  }));
  h.findMany.mockResolvedValue([]);
  h.readMemory.mockResolvedValue({});
  h.writeMemory.mockResolvedValue(undefined);
});

describe("prepareBatch", () => {
  it("reads the oldest undispatched events, bounded", async () => {
    h.findMany.mockResolvedValue([ev("a"), ev("b")]);
    const out = await prepareBatch();
    expect(h.findMany).toHaveBeenCalledWith({
      where: { dispatchedAt: null },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      take: DISPATCH_BATCH,
    });
    expect(out.ids).toEqual(["a", "b"]);
  });

  it("hands the batch to a registered fan-out, outside any transaction", async () => {
    const prepare = vi.fn().mockResolvedValue({ subs: 1 });
    registerFanOut({ prepare, commit: vi.fn() });
    h.findMany.mockResolvedValue([ev("a")]);
    const out = await prepareBatch();
    expect(prepare).toHaveBeenCalledWith([ev("a")], expect.any(Function));
    expect(out.prepared).toEqual({ subs: 1 });
    expect(out.failures).toEqual([]);
    expect(h.transaction).not.toHaveBeenCalled();
  });

  it("collects the failures the fan-out reports", async () => {
    const err = new Error("check");
    registerFanOut({
      prepare: async (_events, report) => {
        report("a", "subscription s1", err);
        return null;
      },
      commit: vi.fn(),
    });
    h.findMany.mockResolvedValue([ev("a")]);
    expect((await prepareBatch()).failures).toEqual([{ eventId: "a", label: "subscription s1", error: err }]);
  });

  it("skips the fan-out when there is nothing to prepare", async () => {
    const prepare = vi.fn();
    registerFanOut({ prepare, commit: vi.fn() });
    await prepareBatch();
    expect(prepare).not.toHaveBeenCalled();
  });
});

describe("commitBatch", () => {
  it("does nothing for an empty batch", async () => {
    expect(await commitBatch([], undefined)).toBe(0);
    expect(h.transaction).not.toHaveBeenCalled();
  });

  it("takes the advisory lock before reading anything", async () => {
    const order: string[] = [];
    h.tx.$executeRaw.mockImplementation(async () => void order.push("raw"));
    h.tx.event.findMany.mockImplementation(async () => (order.push("select"), []));
    await commitBatch(["a"], undefined);
    expect(order).toEqual(["raw", "select"]);
  });

  it("re-selects only still-undispatched rows and skips the rest", async () => {
    await commitBatch(["a", "b"], undefined);
    expect(h.tx.event.findMany.mock.calls[0]![0].where).toEqual({ id: { in: ["a", "b"] }, dispatchedAt: null });
    expect(h.tx.$queryRaw).not.toHaveBeenCalled();
  });

  it("numbers the rows it took in ascending position order and returns their count", async () => {
    h.tx.event.findMany.mockResolvedValue([ev("a"), ev("b"), ev("c")]);
    h.tx.$queryRaw.mockResolvedValue([{ n: 12n }, { n: 10n }, { n: 11n }]);
    expect(await commitBatch(["a", "b", "c"], undefined)).toBe(3);
    const update = h.tx.$executeRaw.mock.calls[1]!;
    expect(update.slice(1)).toEqual([["a", "b", "c"], ["10", "11", "12"]]);
  });

  it("runs the fan-out inside the same transaction with the prepared data", async () => {
    const commit = vi.fn();
    registerFanOut({ prepare: vi.fn(), commit });
    h.tx.event.findMany.mockResolvedValue([ev("a")]);
    h.tx.$queryRaw.mockResolvedValue([{ n: 1n }]);
    await commitBatch(["a"], { p: 1 });
    expect(commit).toHaveBeenCalledWith(h.tx, [ev("a")], { p: 1 });
  });

  it("propagates a fan-out failure so no position is kept", async () => {
    registerFanOut({ prepare: vi.fn(), commit: vi.fn().mockRejectedValue(new Error("fan")) });
    h.tx.event.findMany.mockResolvedValue([ev("a")]);
    h.tx.$queryRaw.mockResolvedValue([{ n: 1n }]);
    await expect(commitBatch(["a"], undefined)).rejects.toThrow("fan");
  });
});

describe("pruneEvents", () => {
  const old = (id: string, at = "2026-10-01T00:00:00Z") => ({ id, occurredAt: new Date(at) });

  it("deletes dispatched events older than the retention window by id", async () => {
    h.tx.event.findMany.mockResolvedValue([old("a"), old("b")]);
    expect(await pruneEvents(NOW, 30)).toBe(2);
    expect(h.tx.event.findMany.mock.calls[0]![0]).toMatchObject({
      where: { dispatchedAt: { not: null }, occurredAt: { lt: new Date("2026-11-04T00:00:00Z") } },
      orderBy: { occurredAt: "asc" },
      take: PRUNE_BATCH,
    });
    expect(h.tx.event.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["a", "b"] } } });
  });

  it("does nothing when nothing is old enough", async () => {
    expect(await pruneEvents(NOW, 30)).toBe(0);
    expect(h.tx.event.deleteMany).not.toHaveBeenCalled();
  });

  it("works in bounded batches and stops at the first short one", async () => {
    const full = Array.from({ length: PRUNE_BATCH }, (_, i) => old(`e${i}`));
    h.tx.event.findMany.mockResolvedValueOnce(full).mockResolvedValueOnce([old("z")]);
    expect(await pruneEvents(NOW, 30)).toBe(PRUNE_BATCH + 1);
    expect(h.tx.event.deleteMany).toHaveBeenCalledTimes(2);
    expect(h.tx.event.deleteMany.mock.calls[0]![0].where.id.in).toHaveLength(PRUNE_BATCH);
    expect(h.transaction).toHaveBeenCalledTimes(2);
  });

  it("caps the passes of one run", async () => {
    h.tx.event.findMany.mockImplementation(async () => Array.from({ length: PRUNE_BATCH }, (_, i) => old(`e${i}`)));
    await pruneEvents(NOW, 30);
    expect(h.transaction.mock.calls.length).toBeLessThanOrEqual(20);
  });

  it("lets the fan-out clear dependent rows first, bounded to the batch when it is full", async () => {
    const order: string[] = [];
    const beforePrune = vi.fn(async (_tx: unknown, _cutoff: Date) => void order.push("deliveries"));
    registerFanOut({ prepare: vi.fn(), commit: vi.fn(), beforePrune });
    const full = Array.from({ length: PRUNE_BATCH }, (_, i) => old(`e${i}`, "2026-10-02T00:00:00.000Z"));
    h.tx.event.findMany.mockResolvedValueOnce(full).mockResolvedValueOnce([old("z")]);
    h.tx.event.deleteMany.mockImplementation(async ({ where }) => (order.push("events"), { count: where.id.in.length }));
    await pruneEvents(NOW, 30);
    expect(order.slice(0, 2)).toEqual(["deliveries", "events"]);
    expect(vi.mocked(beforePrune).mock.calls[0]![1]).toEqual(new Date("2026-10-02T00:00:00.001Z"));
    expect(vi.mocked(beforePrune).mock.calls[1]![1]).toEqual(new Date("2026-11-04T00:00:00Z"));
  });
});

describe("runEventsDispatch", () => {
  it("declares a 30 day retention setting", () => {
    expect(EVENTS_DISPATCH_SETTINGS[0]).toMatchObject({ key: "retentionDays", default: 30 });
  });

  const ctx = (over: Record<string, unknown> = {}) => ({
    now: NOW,
    lastSuccessAt: null,
    settings: { retentionDays: 7 },
    ...over,
  });

  it("dispatches, prunes with the setting, and reports counts", async () => {
    h.findMany.mockResolvedValue([ev("a")]);
    h.tx.event.findMany.mockResolvedValue([ev("a")]);
    h.tx.$queryRaw.mockResolvedValue([{ n: 1n }]);
    const out = await runEventsDispatch(ctx());
    expect(out.items).toBe(1);
    expect(out.note).toBe("pruned 1");
    expect(h.tx.event.findMany.mock.calls.at(-1)![0].where.occurredAt.lt).toEqual(new Date("2026-11-27T00:00:00Z"));
    expect(h.kick).not.toHaveBeenCalled();
  });

  it("does not prune on a kick run", async () => {
    await runEventsDispatch(ctx({ kick: true }));
    expect(h.tx.event.deleteMany).not.toHaveBeenCalled();
    expect(h.tx.event.findMany).not.toHaveBeenCalled();
  });

  it("prunes at most once an hour", async () => {
    h.tx.event.findMany.mockResolvedValue([]);
    await runEventsDispatch(ctx());
    const findsAfterFirst = h.transaction.mock.calls.length;
    await runEventsDispatch(ctx({ now: new Date(NOW.getTime() + 30 * 60_000) }));
    expect(h.transaction.mock.calls.length).toBe(findsAfterFirst);
    await runEventsDispatch(ctx({ now: new Date(NOW.getTime() + 61 * 60_000) }));
    expect(h.transaction.mock.calls.length).toBe(findsAfterFirst + 1);
  });

  it("retries the prune on the next run when it failed", async () => {
    h.transaction.mockRejectedValueOnce(new Error("db"));
    await expect(runEventsDispatch(ctx())).rejects.toThrow("db");
    await runEventsDispatch(ctx());
    expect(h.tx.event.findMany).toHaveBeenCalled();
  });

  it("asks for another run when the batch was full", async () => {
    h.findMany.mockResolvedValue(Array.from({ length: DISPATCH_BATCH }, (_, i) => ev(`e${i}`)));
    await runEventsDispatch(ctx({ settings: { retentionDays: 30 } }));
    expect(h.kick).toHaveBeenCalledOnce();
  });

  describe("when a fan-out check fails", () => {
    const failOn = (...eventIds: string[]) =>
      registerFanOut({
        prepare: async (_events, report) => {
          for (const id of eventIds) report(id, "subscription s1", new Error("visibility down"));
          return null;
        },
        commit: vi.fn(),
      });
    const SRC = "source:subscription s1";
    const HOUR_AGO = new Date(NOW.getTime() - GIVE_UP_AFTER_MS).toISOString();
    const committedIds = () => h.tx.event.findMany.mock.calls[0][0].where.id.in;
    const kickCtx = (over: Record<string, unknown> = {}) => ctx({ kick: true, ...over });

    beforeEach(() => {
      h.findMany.mockResolvedValue([ev("a"), ev("b"), ev("c")]);
      h.tx.event.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.map((id) => ({ id })),
      );
    });

    it("dispatches the events before it, holds the rest, and counts the failure", async () => {
      failOn("b");
      const out = await runEventsDispatch(kickCtx());
      expect(committedIds()).toEqual(["a"]);
      expect(out).toMatchObject({ items: 1, failed: 1, note: "waiting on event b" });
      expect(out.errors).toEqual(["event b subscription s1: visibility down"]);
      expect(h.readMemory).toHaveBeenCalledWith(EVENTS_DISPATCH_JOB, NOW, 7);
      expect(h.writeMemory).toHaveBeenCalledWith(EVENTS_DISPATCH_JOB, { b: NOW.toISOString(), [SRC]: NOW.toISOString() }, 500);
    });

    it("stamps every failing event in the batch, not just the first", async () => {
      failOn("b", "c");
      await runEventsDispatch(kickCtx());
      expect(h.writeMemory.mock.calls[0][1]).toEqual({ b: NOW.toISOString(), c: NOW.toISOString(), [SRC]: NOW.toISOString() });
    });

    it("keeps the first failure time across runs", async () => {
      failOn("b");
      const first = new Date(NOW.getTime() - 10 * 60_000).toISOString();
      h.readMemory.mockResolvedValue({ b: first, [SRC]: first });
      await runEventsDispatch(kickCtx());
      expect(h.writeMemory).not.toHaveBeenCalled();
    });

    it("commits nothing when the first event fails", async () => {
      failOn("a");
      const out = await runEventsDispatch(kickCtx());
      expect(h.transaction).not.toHaveBeenCalled();
      expect(out).toMatchObject({ items: 0, failed: 1 });
    });

    it("does not ask for another run while held, even with a full batch", async () => {
      h.findMany.mockResolvedValue(Array.from({ length: DISPATCH_BATCH }, (_, i) => ev(`e${i}`)));
      failOn("e5");
      await runEventsDispatch(kickCtx());
      expect(h.kick).not.toHaveBeenCalled();
    });

    it("dispatches the event without the failed deliveries after an hour, and forgets it", async () => {
      failOn("b");
      h.readMemory.mockResolvedValue({ b: HOUR_AGO, z: NOW.toISOString() });
      const out = await runEventsDispatch(kickCtx());
      expect(committedIds()).toEqual(["a", "b", "c"]);
      expect(out).toMatchObject({ items: 3, failed: 1, note: undefined });
      expect(out.errors).toEqual(["event b subscription s1, delivery dropped after an hour: visibility down"]);
      expect(h.writeMemory).toHaveBeenCalledWith(EVENTS_DISPATCH_JOB, { z: NOW.toISOString(), [SRC]: NOW.toISOString() }, 500);
    });

    it("stops at a later failing event after giving up on an earlier one", async () => {
      failOn("a", "c");
      h.readMemory.mockResolvedValue({ a: HOUR_AGO });
      const out = await runEventsDispatch(kickCtx());
      expect(committedIds()).toEqual(["a", "b"]);
      expect(out).toMatchObject({ items: 2, failed: 2, note: "waiting on event c" });
      expect(h.writeMemory).toHaveBeenCalledWith(EVENTS_DISPATCH_JOB, { c: NOW.toISOString(), [SRC]: NOW.toISOString() }, 500);
    });

    it("releases every event a subscription holds once that subscription has failed for an hour", async () => {
      failOn("a", "b", "c");
      h.readMemory.mockResolvedValue({ [SRC]: HOUR_AGO });
      const out = await runEventsDispatch(kickCtx());
      expect(committedIds()).toEqual(["a", "b", "c"]);
      expect(out).toMatchObject({ items: 3, failed: 3, note: undefined });
      expect(h.writeMemory).not.toHaveBeenCalled();
    });

    it("still holds an event when another of its subscriptions only just started failing", async () => {
      registerFanOut({
        prepare: async (_events, report) => {
          report("b", "subscription s1", new Error("down"));
          report("b", "subscription s2", new Error("down"));
          return null;
        },
        commit: vi.fn(),
      });
      h.readMemory.mockResolvedValue({ [SRC]: HOUR_AGO });
      const out = await runEventsDispatch(kickCtx());
      expect(committedIds()).toEqual(["a"]);
      expect(out.note).toBe("waiting on event b");
    });

    it("forgets a subscription once it stops failing, then stops reading the memory", async () => {
      registerFanOut({ prepare: vi.fn().mockResolvedValue(null), commit: vi.fn() });
      h.readMemory.mockResolvedValue({ [SRC]: HOUR_AGO });
      const out = await runEventsDispatch(kickCtx());
      expect(out).toMatchObject({ items: 3, failed: 0, errors: [] });
      expect(h.writeMemory).toHaveBeenCalledExactlyOnceWith(EVENTS_DISPATCH_JOB, {}, 500);

      h.readMemory.mockClear();
      await runEventsDispatch(kickCtx());
      expect(h.readMemory).not.toHaveBeenCalled();
    });
  });
});
