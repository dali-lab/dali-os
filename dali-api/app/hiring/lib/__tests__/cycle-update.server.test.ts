import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit, type EventTx } from "~/lib/events/emit.server";
import { updateCycle } from "~/hiring/lib/cycle-update.server";

const db = prisma as any;
const tx = {
  applicationCycle: { update: vi.fn() },
} as unknown as EventTx & { applicationCycle: Record<string, ReturnType<typeof vi.fn>> };
const request = new Request("http://x");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  db.applicationCycle = { findFirst: vi.fn().mockResolvedValue({ anonymizeReview: false, closeDate: null }), update: vi.fn() };
});

describe("updateCycle", () => {
  it("writes and emits only the fields that changed", async () => {
    const closeDate = new Date("2026-06-01T00:00:00Z");
    const fields = await updateCycle(
      { cycleId: "c1", data: { anonymizeReview: false, closeDate }, actorId: "u1", request },
    );
    expect(fields).toEqual(["closeDate"]);
    expect(db.applicationCycle.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { anonymizeReview: false, closeDate },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "hiring.cycle.updated",
      entityId: "c1",
      actor: { kind: "member", userId: "u1" },
      data: { cycleId: "c1", fields: ["closeDate"] },
      request,
    });
  });

  it("does nothing when no field changed", async () => {
    expect(await updateCycle({ cycleId: "c1", data: { anonymizeReview: false }, actorId: "u1" })).toEqual([]);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.applicationCycle.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("compares dates by value", async () => {
    db.applicationCycle.findFirst.mockResolvedValue({ closeDate: new Date("2026-06-01T00:00:00Z") });
    expect(await updateCycle({ cycleId: "c1", data: { closeDate: new Date("2026-06-01T00:00:00Z") } })).toEqual([]);
  });

  it("emits as the system without an actor", async () => {
    await updateCycle({ cycleId: "c1", data: { anonymizeReview: true } });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ actor: { kind: "system" } });
  });

  it("reads on the global client and writes on a passed tx instead of opening one", async () => {
    await updateCycle({ cycleId: "c1", data: { anonymizeReview: true }, actorId: "u1" }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.applicationCycle.findFirst).toHaveBeenCalled();
    expect(tx.applicationCycle.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { anonymizeReview: true } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, expect.objectContaining({ type: "hiring.cycle.updated" }));
  });

  it("emits nothing when the write throws", async () => {
    db.applicationCycle.update.mockRejectedValue(new Error("boom"));
    await expect(updateCycle({ cycleId: "c1", data: { anonymizeReview: true } })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
