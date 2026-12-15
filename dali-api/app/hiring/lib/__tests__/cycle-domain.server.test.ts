import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit, emitMany, type EventTx } from "~/lib/events/emit.server";
import { addCycleDomains, removeCycleDomains, setCycleDomain } from "~/hiring/lib/cycle-domain.server";

const db = prisma as any;
const request = new Request("http://x");
const key = { domainId_applicationCycleId: { domainId: "d1", applicationCycleId: "c1" } };
const tx = {
  domainApplicationCycle: { create: vi.fn(), update: vi.fn() },
} as unknown as EventTx & { domainApplicationCycle: Record<string, ReturnType<typeof vi.fn>> };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  db.domainApplicationCycle = {
    findUnique: vi.fn().mockResolvedValue(null),
    create: vi.fn(),
    update: vi.fn(),
    createManyAndReturn: vi.fn().mockImplementation(async ({ data }: any) => data),
    findMany: vi.fn().mockResolvedValue([]),
    deleteMany: vi.fn(),
  };
});

describe("setCycleDomain", () => {
  it("creates a missing link and emits added with the written fields", async () => {
    expect(
      await setCycleDomain({ cycleId: "c1", domainId: "d1", data: { isReady: true }, actorId: "u1", forced: true, request }),
    ).toBe("added");
    expect(db.domainApplicationCycle.create).toHaveBeenCalledWith({
      data: { domainId: "d1", applicationCycleId: "c1", isReady: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "hiring.cycle.domain.updated",
      entityId: "d1",
      actor: { kind: "member", userId: "u1" },
      data: { cycleId: "c1", domainId: "d1", change: "added", fields: ["isReady"] },
      auditMetadata: { ready: true, forced: true },
      request,
    });
  });

  it("updates an existing link, recording the rubric before and after", async () => {
    db.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: true, rubricVersionId: "rv0" });
    expect(await setCycleDomain({ cycleId: "c1", domainId: "d1", data: { rubricVersionId: "rv1" }, actorId: "u1" })).toBe("updated");
    expect(db.domainApplicationCycle.update).toHaveBeenCalledWith({ where: key, data: { rubricVersionId: "rv1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      db,
      expect.objectContaining({
        data: { cycleId: "c1", domainId: "d1", change: "updated", fields: ["rubricVersionId"] },
        auditMetadata: { before: "rv0", after: "rv1" },
      }),
    );
  });

  it("does nothing when the link already has those values", async () => {
    db.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: true, closeDate: null });
    expect(await setCycleDomain({ cycleId: "c1", domainId: "d1", data: { isReady: true, closeDate: null } })).toBe("unchanged");
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("links a bare domain when there is nothing to set, as the system without an actor", async () => {
    await setCycleDomain({ cycleId: "c1", domainId: "d1", data: {} });
    expect(db.domainApplicationCycle.create).toHaveBeenCalledWith({ data: { domainId: "d1", applicationCycleId: "c1" } });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ actor: { kind: "system" }, data: { change: "added", fields: [] } });
  });

  it("uses a passed tx", async () => {
    await setCycleDomain({ cycleId: "c1", domainId: "d1", data: { isReady: true }, actorId: "u1" }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.domainApplicationCycle.create).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, expect.anything());
  });

  it("emits nothing when the write throws", async () => {
    db.domainApplicationCycle.create.mockRejectedValue(new Error("boom"));
    await expect(setCycleDomain({ cycleId: "c1", domainId: "d1", data: { isReady: true } })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("addCycleDomains", () => {
  it("emits one added event per created link, in chunks of 200", async () => {
    await addCycleDomains({ cycleId: "c1", domainIds: Array.from({ length: 250 }, (_, i) => `d${i}`), actorId: "u1", request });
    expect(vi.mocked(emitMany).mock.calls.map((c) => c[1].length)).toEqual([200, 50]);
    expect(vi.mocked(emitMany).mock.calls[0]![1][0]).toEqual({
      type: "hiring.cycle.domain.updated",
      entityId: "d0",
      actor: { kind: "member", userId: "u1" },
      data: { cycleId: "c1", domainId: "d0", change: "added", fields: [] },
      request,
    });
  });

  it("does nothing for an empty list", async () => {
    await addCycleDomains({ cycleId: "c1", domainIds: [] });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("emits nothing when the insert throws", async () => {
    db.domainApplicationCycle.createManyAndReturn.mockRejectedValue(new Error("boom"));
    await expect(addCycleDomains({ cycleId: "c1", domainIds: ["d1"] })).rejects.toThrow("boom");
    expect(emitMany).not.toHaveBeenCalled();
  });
});

describe("removeCycleDomains", () => {
  it("deletes the matching links in the cycle and emits removed for each", async () => {
    db.domainApplicationCycle.findMany.mockResolvedValue([{ domainId: "d1" }, { domainId: "d2" }]);
    expect(await removeCycleDomains({ cycleId: "c1", where: { domainId: { in: ["d1", "d2"] } }, actorId: "u1" })).toEqual(["d1", "d2"]);
    expect(db.domainApplicationCycle.deleteMany).toHaveBeenCalledWith({
      where: { domainId: { in: ["d1", "d2"] }, applicationCycleId: "c1" },
    });
    expect(vi.mocked(emitMany).mock.calls[0]![1].map((e: any) => [e.entityId, e.data.change])).toEqual([
      ["d1", "removed"],
      ["d2", "removed"],
    ]);
  });

  it("does nothing when no link matches", async () => {
    expect(await removeCycleDomains({ cycleId: "c1", where: { domainId: "dx" } })).toEqual([]);
    expect(db.domainApplicationCycle.deleteMany).not.toHaveBeenCalled();
    expect(emitMany).not.toHaveBeenCalled();
  });
});
