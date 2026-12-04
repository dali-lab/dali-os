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
  pruneEvents,
  registerFanOut,
  runEventsDispatch,
} from "../dispatch.server";

const ev = (id: string) => ({ id, type: "x", occurredAt: new Date(0) });
const NOW = new Date("2026-12-04T00:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  registerFanOut(null);
  h.transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(h.tx));
  h.tx.$executeRaw.mockResolvedValue(1);
  h.tx.event.findMany.mockResolvedValue([]);
  h.tx.event.deleteMany.mockResolvedValue({ count: 0 });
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
  it("deletes dispatched events older than the retention window", async () => {
    h.tx.event.deleteMany.mockResolvedValue({ count: 4 });
    expect(await pruneEvents(NOW, 30)).toBe(4);
    expect(h.tx.event.deleteMany).toHaveBeenCalledWith({
      where: { dispatchedAt: { not: null }, occurredAt: { lt: new Date("2026-11-04T00:00:00Z") } },
    });
  });

  it("lets the fan-out clear dependent rows first", async () => {
    const order: string[] = [];
    registerFanOut({
      prepare: vi.fn(),
      commit: vi.fn(),
      beforePrune: async () => void order.push("deliveries"),
    });
    h.tx.event.deleteMany.mockImplementation(async () => (order.push("events"), { count: 0 }));
    await pruneEvents(NOW, 30);
    expect(order).toEqual(["deliveries", "events"]);
  });
});

describe("runEventsDispatch", () => {
  it("declares a 30 day retention setting", () => {
    expect(EVENTS_DISPATCH_SETTINGS[0]).toMatchObject({ key: "retentionDays", default: 30 });
  });

  it("dispatches, prunes with the setting, and reports counts", async () => {
    h.findMany.mockResolvedValue([ev("a")]);
    h.tx.event.findMany.mockResolvedValue([ev("a")]);
    h.tx.$queryRaw.mockResolvedValue([{ n: 1n }]);
    h.tx.event.deleteMany.mockResolvedValue({ count: 2 });
    const out = await runEventsDispatch({ now: NOW, lastSuccessAt: null, settings: { retentionDays: 7 } });
    expect(out).toEqual({ items: 1, note: "pruned 2" });
    expect(h.tx.event.deleteMany.mock.calls[0]![0].where.occurredAt.lt).toEqual(new Date("2026-11-27T00:00:00Z"));
    expect(h.kick).not.toHaveBeenCalled();
  });

  it("asks for another run when the batch was full", async () => {
    h.findMany.mockResolvedValue(Array.from({ length: DISPATCH_BATCH }, (_, i) => ev(`e${i}`)));
    await runEventsDispatch({ now: NOW, lastSuccessAt: null, settings: { retentionDays: 30 } });
    expect(h.kick).toHaveBeenCalledOnce();
  });
});
