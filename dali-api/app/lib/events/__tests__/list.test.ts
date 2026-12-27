import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ findMany: vi.fn(), aggregate: vi.fn(), task: vi.fn(), owner: vi.fn(), redact: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: { event: { findMany: h.findMany, aggregate: h.aggregate } } }));
vi.mock("../visibility.server", () => ({ VISIBILITY: { task: h.task, "owner-only": h.owner }, REDACTION: { task: h.redact } }));

import { EventsInputError, listEvents, MAX_LIST_LIMIT, VISIBILITY_CONCURRENCY } from "../list.server";

const request = new Request("http://x");
const viewer = { userId: "u1" };
const row = (position: number, over: Record<string, unknown> = {}) => ({
  id: `e${position}`,
  type: "task.status.changed",
  entityType: "Task",
  entityId: `t${position}`,
  actorId: "u9",
  actorKind: "member",
  data: { from: "Todo", to: "Done", projectId: "p" },
  occurredAt: new Date("2026-12-04T00:00:00Z"),
  position: BigInt(position),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.task.mockResolvedValue(true);
  h.owner.mockResolvedValue(true);
  h.redact.mockImplementation(async (e: unknown) => e);
  h.findMany.mockResolvedValue([]);
  h.aggregate.mockResolvedValue({ _max: { position: 7n } });
});

describe("listEvents without a cursor", () => {
  it("returns no events and the current position", async () => {
    expect(await listEvents({ viewer, request })).toEqual({ events: [], next: "7" });
    expect(h.findMany).not.toHaveBeenCalled();
  });

  it("starts at zero when nothing has been dispatched", async () => {
    h.aggregate.mockResolvedValue({ _max: { position: null } });
    expect((await listEvents({ viewer, request })).next).toBe("0");
  });
});

describe("listEvents with a cursor", () => {
  it("reads dispatched events after the cursor in position order", async () => {
    h.findMany.mockResolvedValue([row(5), row(6)]);
    const out = await listEvents({ viewer, request, after: "4" });
    expect(h.findMany).toHaveBeenCalledWith({
      where: { position: { gt: 4n } },
      orderBy: { position: "asc" },
      take: 100,
    });
    expect(out.events.map((e) => e.position)).toEqual(["5", "6"]);
    expect(out.next).toBe("6");
    expect(out.events[0]).toMatchObject({ type: "task.status.changed", entity: { type: "Task", id: "t5" }, version: 1 });
  });

  it("keeps the cursor when nothing is new", async () => {
    expect(await listEvents({ viewer, request, after: "9" })).toEqual({ events: [], next: "9" });
  });

  it("filters by type", async () => {
    await listEvents({ viewer, request, after: "0", types: ["task.status.changed"] });
    expect(h.findMany.mock.calls[0]![0].where).toEqual({ position: { gt: 0n }, type: { in: ["task.status.changed"] } });
  });

  it("clamps the limit to the maximum and rejects a bad one", async () => {
    await listEvents({ viewer, request, after: "0", limit: 9999 });
    expect(h.findMany.mock.calls[0]![0].take).toBe(MAX_LIST_LIMIT);
    await expect(listEvents({ viewer, request, after: "0", limit: 0 })).rejects.toBeInstanceOf(EventsInputError);
    await expect(listEvents({ viewer, request, after: "0", limit: 1.5 })).rejects.toBeInstanceOf(EventsInputError);
  });

  it("rejects a cursor that is not a position", async () => {
    for (const after of ["abc", "-1", "1.5", ""]) {
      await expect(listEvents({ viewer, request, after })).rejects.toBeInstanceOf(EventsInputError);
    }
  });

  it("drops events the viewer may not see but still advances past them", async () => {
    h.findMany.mockResolvedValue([row(1), row(2), row(3)]);
    h.task.mockImplementation(async (e: { entityId: string }) => e.entityId !== "t2");
    const out = await listEvents({ viewer, request, after: "0" });
    expect(out.events.map((e) => e.position)).toEqual(["1", "3"]);
    h.findMany.mockResolvedValue([row(4)]);
    h.task.mockResolvedValue(false);
    expect(await listEvents({ viewer, request, after: "3" })).toEqual({ events: [], next: "4" });
  });

  it("checks the viewer and request against the rule", async () => {
    h.findMany.mockResolvedValue([row(1)]);
    await listEvents({ viewer, request, after: "0" });
    expect(h.task).toHaveBeenCalledWith(expect.objectContaining({ entityId: "t1" }), viewer, request);
  });

  it("evaluates a rule once per entity within a call", async () => {
    h.findMany.mockResolvedValue([row(1, { entityId: "same" }), row(2, { entityId: "same" }), row(3, { entityId: "other" })]);
    await listEvents({ viewer, request, after: "0" });
    expect(h.task).toHaveBeenCalledTimes(2);
  });

  it("does not share a verdict between actors on the same entity", async () => {
    h.findMany.mockResolvedValue([row(1, { actorId: "a" }), row(2, { actorId: "b" })]);
    await listEvents({ viewer, request, after: "0" });
    expect(h.task).toHaveBeenCalledTimes(2);
  });

  it("hides events whose type left the registry or whose rule is missing", async () => {
    h.findMany.mockResolvedValue([row(1, { type: "retired.event" })]);
    expect((await listEvents({ viewer, request, after: "0" })).events).toEqual([]);
    expect(h.task).not.toHaveBeenCalled();
  });
});

describe("listEvents robustness", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

  it("treats a rule that throws as not visible, logs the event and rule, and keeps going", async () => {
    h.findMany.mockResolvedValue([row(1), row(2), row(3)]);
    h.task.mockImplementation(async (e: { entityId: string }) => {
      if (e.entityId === "t2") throw new Error("db down");
      return true;
    });
    const out = await listEvents({ viewer, request, after: "0" });
    expect(out.events.map((e) => e.position)).toEqual(["1", "3"]);
    expect(out.next).toBe("3");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('"task"'), expect.any(Error));
    expect(vi.mocked(console.error).mock.calls[0]![0]).toContain("e2");
  });

  it("sends each viewer the redacted event, and drops one it couldn't redact", async () => {
    h.findMany.mockResolvedValue([row(1), row(2)]);
    h.redact.mockImplementation(async (e: { entityId: string }) => {
      if (e.entityId === "t2") throw new Error("db down");
      return { ...e, actorId: null };
    });
    const out = await listEvents({ viewer, request, after: "0" });
    expect(h.redact).toHaveBeenCalledWith(expect.objectContaining({ entityId: "t1" }), viewer, request);
    expect(out.events.map((e) => [e.position, e.actor.id])).toEqual([["1", null]]);
    expect(out.next).toBe("2");
  });

  it("treats a rule that throws synchronously the same way", async () => {
    h.findMany.mockResolvedValue([row(1)]);
    h.task.mockImplementation(() => {
      throw new Error("sync");
    });
    expect((await listEvents({ viewer, request, after: "0" })).events).toEqual([]);
  });

  it("runs checks with bounded concurrency and keeps position order", async () => {
    let active = 0;
    let peak = 0;
    h.findMany.mockResolvedValue(Array.from({ length: 60 }, (_, i) => row(i + 1)));
    h.task.mockImplementation(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 1));
      active--;
      return true;
    });
    const out = await listEvents({ viewer, request, after: "0" });
    expect(peak).toBe(VISIBILITY_CONCURRENCY);
    expect(out.events.map((e) => e.position)).toEqual(Array.from({ length: 60 }, (_, i) => String(i + 1)));
  });

  it("separates verdicts for events whose rule reads different data fields", async () => {
    Object.assign(h.task, { keyFields: ["projectId"] });
    h.findMany.mockResolvedValue([
      row(1, { entityId: "same", data: { projectId: "a" } }),
      row(2, { entityId: "same", data: { projectId: "b" } }),
      row(3, { entityId: "same", data: { projectId: "a" } }),
    ]);
    await listEvents({ viewer, request, after: "0" });
    delete (h.task as { keyFields?: unknown }).keyFields;
    expect(h.task).toHaveBeenCalledTimes(2);
  });
});

describe("listEvents gap flag", () => {
  const withOldest = (min: bigint | null) =>
    h.aggregate.mockResolvedValue({ _max: { position: 99n }, _min: { position: min } });

  it("flags a cursor older than the oldest retained event", async () => {
    withOldest(50n);
    h.findMany.mockResolvedValue([row(50)]);
    expect((await listEvents({ viewer, request, after: "10" })).gap).toBe(true);
  });

  it("does not flag a cursor that is contiguous with the oldest retained event", async () => {
    withOldest(50n);
    expect(await listEvents({ viewer, request, after: "49" })).not.toHaveProperty("gap");
    expect(await listEvents({ viewer, request, after: "70" })).not.toHaveProperty("gap");
  });

  it("does not flag an empty table", async () => {
    withOldest(null);
    expect(await listEvents({ viewer, request, after: "0" })).not.toHaveProperty("gap");
  });
});
