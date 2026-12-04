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
  };
});

vi.mock("~/lib/db.server", () => ({ prisma: { event: { findMany: h.findMany }, $transaction: h.transaction } }));
vi.mock("../bus.server", () => ({ kickEventDispatch: h.kick }));

import {
  commitBatch,
  DISPATCH_BATCH,
  EVENTS_DISPATCH_SETTINGS,
  prepareBatch,
  PRUNE_BATCH,
  pruneEvents,
  resetPruneClock,
  registerFanOut,
  runEventsDispatch,
} from "../dispatch.server";

const ev = (id: string) => ({ id, type: "x", occurredAt: new Date(0) });
const NOW = new Date("2026-12-04T00:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  registerFanOut(null);
  resetPruneClock();
  h.transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(h.tx));
  h.tx.$executeRaw.mockResolvedValue(1);
  h.tx.event.findMany.mockResolvedValue([]);
  h.tx.event.deleteMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => ({
    count: where.id.in.length,
  }));
  h.findMany.mockResolvedValue([]);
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
    expect(prepare).toHaveBeenCalledWith([ev("a")]);
    expect(out.prepared).toEqual({ subs: 1 });
    expect(h.transaction).not.toHaveBeenCalled();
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
});
