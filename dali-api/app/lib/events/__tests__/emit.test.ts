import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

const h = vi.hoisted(() => ({ transaction: vi.fn(), kick: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: { $transaction: h.transaction } }));
vi.mock("../bus.server", () => ({ kickEventDispatch: h.kick }));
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
    "test.keyed": {
      label: "Test keyed",
      area: "misc",
      entity: "Thing",
      data: z.object({ field: z.enum(["a", "b", "c"]) }),
      visibility: "owner-only",
      audit: { field: "field", actions: { a: "role.change", b: "cycle.status" } },
    },
  };
  return {
    ...actual,
    EVENTS,
    isEventType: (t: string) => Object.hasOwn(EVENTS, t),
    eventDef: (t: keyof typeof EVENTS) => EVENTS[t],
  };
});

import {
  afterCommit,
  emit,
  emitMany,
  MAX_EMIT_MANY,
  memberActor,
  serviceActor,
  SYSTEM,
  withEvents,
  withEventsTx,
  type EventTx,
} from "../emit.server";

function fakeTx() {
  return {
    event: { create: vi.fn().mockResolvedValue({}), createMany: vi.fn().mockResolvedValue({ count: 0 }) },
    auditLog: { create: vi.fn().mockResolvedValue({}), createMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
}
const asTx = (t: ReturnType<typeof fakeTx>) => t as unknown as EventTx;
const status = { from: "Todo", to: "Done", projectId: "p1" };
const base = { type: "task.status.changed" as const, entityId: "t1", actor: memberActor("u1"), data: status };

let tx: ReturnType<typeof fakeTx>;
beforeEach(() => {
  vi.clearAllMocks();
  tx = fakeTx();
  h.transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(tx));
});

describe("emit", () => {
  it("writes the event row from the registry def", async () => {
    await emit(asTx(tx), base);
    expect(tx.event.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        type: "task.status.changed",
        entityType: "Task",
        entityId: "t1",
        actorId: "u1",
        actorKind: "member",
        data: status,
      },
    });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("records service and system actors", async () => {
    await emit(asTx(tx), { ...base, actor: serviceActor("svc") });
    await emit(asTx(tx), { ...base, actor: SYSTEM });
    await emit(asTx(tx), { ...base, actor: { user: { id: "u2" } } });
    const rows = tx.event.create.mock.calls.map((c) => [c[0].data.actorKind, c[0].data.actorId]);
    expect(rows).toEqual([["service", "svc"], ["system", null], ["member", "u2"]]);
  });

  it("rejects data that fails the schema, writing nothing", async () => {
    await expect(emit(asTx(tx), { ...base, data: { from: "Todo" } as never })).rejects.toThrow();
    expect(tx.event.create).not.toHaveBeenCalled();
  });

  it("drops fields the schema does not declare", async () => {
    await emit(asTx(tx), { ...base, data: { ...status, secret: "x" } as never });
    expect(tx.event.create.mock.calls[0]![0].data.data).toEqual(status);
  });

  it("rejects an unknown type", async () => {
    await expect(emit(asTx(tx), { ...base, type: "nope" } as never)).rejects.toThrow('Unknown event type "nope"');
  });

  it("refuses the global client", async () => {
    const global = { ...tx, $connect: vi.fn() };
    await expect(emit(global as unknown as EventTx, base)).rejects.toThrow(/withEvents/);
    expect(tx.event.create).not.toHaveBeenCalled();
  });

  it("types data from the event's schema", () => {
    expectTypeOf(emit<"task.status.changed">).parameter(1).toMatchTypeOf<{ data: { from: string; to: string; projectId: string } }>();
  });

  it("writes the audit row in the same call with the registry action", async () => {
    const request = new Request("http://x", { headers: { "Fly-Client-IP": "9.9.9.9", "User-Agent": "ua" } });
    await emit(asTx(tx), {
      type: "test.audited" as never,
      entityId: "x1",
      actor: memberActor("u1"),
      data: { n: 1 } as never,
      request,
      auditMetadata: { extra: "y" },
    });
    expect(tx.auditLog.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        action: "role.change",
        userId: "u1",
        targetId: "x1",
        metadata: { n: 1, extra: "y" },
        ip: "9.9.9.9",
        userAgent: "ua",
      },
    });
  });

  it("writes the audit action keyed by the data and none for an unkeyed value", async () => {
    const args = { entityId: "x1", actor: memberActor("u1") };
    await emit(asTx(tx), { ...args, type: "test.keyed" as never, data: { field: "b" } as never });
    expect(tx.auditLog.create.mock.calls[0]![0].data).toMatchObject({ action: "cycle.status", metadata: { field: "b" } });
    tx.auditLog.create.mockClear();
    await emit(asTx(tx), { ...args, type: "test.keyed" as never, data: { field: "c" } as never });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    expect(tx.event.create).toHaveBeenCalledTimes(2);
  });

  it("emitMany audits keyed events by their own data", async () => {
    const mk = (field: string) => ({ type: "test.keyed" as never, entityId: field, actor: SYSTEM, data: { field } as never });
    await emitMany(asTx(tx), [mk("a"), mk("c"), mk("b")]);
    expect(tx.auditLog.createMany.mock.calls[0]![0].data.map((d: { action: string }) => d.action)).toEqual(["role.change", "cycle.status"]);
  });

  it("targets the audit row at auditTargetId while the event keeps entityId", async () => {
    await emit(asTx(tx), {
      type: "test.audited" as never,
      entityId: "x1",
      actor: memberActor("u1"),
      data: { n: 1 } as never,
      auditTargetId: "person1",
    });
    expect(tx.event.create.mock.calls[0]![0].data.entityId).toBe("x1");
    expect(tx.auditLog.create.mock.calls[0]![0].data.targetId).toBe("person1");
  });

  it("leaves audit ip and user agent empty without a request", async () => {
    await emit(asTx(tx), { type: "test.audited" as never, entityId: "x1", actor: SYSTEM, data: { n: 1 } as never });
    expect(tx.auditLog.create.mock.calls[0]![0].data).toMatchObject({ userId: null, ip: null, userAgent: null });
  });

  it("propagates a failing audit write so the transaction rolls back", async () => {
    tx.auditLog.create.mockRejectedValue(new Error("audit down"));
    await expect(
      emit(asTx(tx), { type: "test.audited" as never, entityId: "x1", actor: SYSTEM, data: { n: 1 } as never }),
    ).rejects.toThrow("audit down");
  });
});

describe("emitMany", () => {
  it("writes all events in one createMany", async () => {
    await emitMany(asTx(tx), [base, { ...base, entityId: "t2" }]);
    expect(tx.event.createMany).toHaveBeenCalledOnce();
    expect(tx.event.createMany.mock.calls[0]![0].data.map((d: { entityId: string }) => d.entityId)).toEqual(["t1", "t2"]);
    expect(tx.event.create).not.toHaveBeenCalled();
  });

  it("writes audit rows only for events that claim one", async () => {
    await emitMany(asTx(tx), [base, { type: "test.audited" as never, entityId: "x", actor: SYSTEM, data: { n: 2 } as never }]);
    expect(tx.auditLog.createMany.mock.calls[0]![0].data).toHaveLength(1);
  });

  it("does nothing for an empty list", async () => {
    await emitMany(asTx(tx), []);
    expect(tx.event.createMany).not.toHaveBeenCalled();
  });

  it("writes exactly the limit in one batch", async () => {
    await emitMany(asTx(tx), Array.from({ length: MAX_EMIT_MANY }, () => base));
    expect(tx.event.createMany).toHaveBeenCalledOnce();
  });

  it("chunks larger lists in order, with audit rows per chunk, and kicks once", async () => {
    const audited = (n: number) => ({ type: "test.audited" as never, entityId: `x${n}`, actor: SYSTEM, data: { n } as never });
    const total = MAX_EMIT_MANY * 2 + 5;
    await emitMany(asTx(tx), Array.from({ length: total }, (_, i) => audited(i)));
    const sizes = tx.event.createMany.mock.calls.map((c) => (c[0] as { data: unknown[] }).data.length);
    expect(sizes).toEqual([MAX_EMIT_MANY, MAX_EMIT_MANY, 5]);
    expect(tx.auditLog.createMany.mock.calls.map((c) => (c[0] as { data: unknown[] }).data.length)).toEqual(sizes);
    expect(tx.event.createMany.mock.calls[2]![0].data[0].entityId).toBe(`x${MAX_EMIT_MANY * 2}`);
    expect(h.kick).toHaveBeenCalledTimes(1);
  });

  it("validates every event before writing any", async () => {
    await expect(emitMany(asTx(tx), [base, { ...base, data: {} as never }])).rejects.toThrow();
    expect(tx.event.createMany).not.toHaveBeenCalled();
  });

  it("refuses the global client", async () => {
    await expect(emitMany({ ...tx, $connect: vi.fn() } as unknown as EventTx, [base])).rejects.toThrow(/withEvents/);
  });
});

describe("withEvents", () => {
  it("hands the callback the transaction client and returns its result", async () => {
    const out = await withEvents(async (t) => {
      expect(t).toBe(tx);
      return 42;
    });
    expect(out).toBe(42);
  });

  it("forwards transaction options", async () => {
    await withEvents(async () => {}, { timeout: 9000 });
    expect(h.transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 9000 });
  });

  it("forwards the isolation level", async () => {
    await withEvents(async () => {}, { isolationLevel: "Serializable" });
    expect(h.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it("kicks the dispatcher once after commit, not during the transaction", async () => {
    const during: number[] = [];
    await withEvents(async (t) => {
      await emit(t, base);
      await emit(t, base);
      during.push(h.kick.mock.calls.length);
    });
    expect(during).toEqual([0]);
    expect(h.kick).toHaveBeenCalledOnce();
  });

  it("does not kick when the transaction rolls back", async () => {
    await expect(
      withEvents(async (t) => {
        await emit(t, base);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(h.kick).not.toHaveBeenCalled();
  });

  it("does not kick when the transaction itself fails to commit", async () => {
    h.transaction.mockImplementation(async (fn: (t: unknown) => unknown) => {
      await fn(tx);
      throw new Error("commit failed");
    });
    await expect(withEvents(async (t) => emit(t, base))).rejects.toThrow("commit failed");
    expect(h.kick).not.toHaveBeenCalled();
  });

  it("runs afterCommit callbacks after the commit only", async () => {
    const cb = vi.fn();
    await withEvents(async () => afterCommit(cb));
    expect(cb).toHaveBeenCalledOnce();
    const skipped = vi.fn();
    await expect(
      withEvents(async () => {
        afterCommit(skipped);
        throw new Error("x");
      }),
    ).rejects.toThrow();
    expect(skipped).not.toHaveBeenCalled();
  });
});

describe("withEventsTx", () => {
  it("reuses a given transaction without opening another", async () => {
    const out = await withEventsTx(asTx(tx), async (t) => (t === asTx(tx) ? "same" : "other"));
    expect(out).toBe("same");
    expect(h.transaction).not.toHaveBeenCalled();
  });

  it("opens its own when given none", async () => {
    await withEventsTx(undefined, async () => {});
    expect(h.transaction).toHaveBeenCalledOnce();
  });

  it("joins the outer queue so the kick waits for the outer commit", async () => {
    await withEvents(async (outer) => {
      await withEventsTx(outer, (t) => emit(t, base));
      expect(h.kick).not.toHaveBeenCalled();
    });
    expect(h.kick).toHaveBeenCalledOnce();
  });
});
