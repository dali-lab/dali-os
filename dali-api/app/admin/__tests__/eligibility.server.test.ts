import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/promotion-notify.server", () => ({ notifyAdminsOfLevelAdvance: vi.fn().mockResolvedValue(undefined) }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { notifyAdminsOfLevelAdvance } from "~/lib/promotion-notify.server";
import { parseLevel } from "~/admin/lib/eligibility";
import {
  addOrUpdateEligibility,
  applyEligibilityWithNotify,
  removeEligibility,
} from "~/admin/lib/eligibility.server";

const db = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.domainEligibility = {
    findUnique: vi.fn().mockResolvedValue(null),
    upsert: vi.fn().mockResolvedValue({ id: "e1" }),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
});

describe("parseLevel", () => {
  it("accepts the three valid levels", () => {
    expect(parseLevel("P1")).toBe("P1");
    expect(parseLevel("P2")).toBe("P2");
    expect(parseLevel("P3")).toBe("P3");
  });

  it("rejects unknown values, numbers, and missing input", () => {
    expect(parseLevel("P0")).toBeNull();
    expect(parseLevel("p1")).toBeNull();
    expect(parseLevel(null)).toBeNull();
    expect(parseLevel(undefined)).toBeNull();
    expect(parseLevel(2)).toBeNull();
  });
});

const request = new Request("http://x");

describe("addOrUpdateEligibility", () => {
  const args = { userId: "u1", domainId: "d1", level: "P2" as const, actorId: "actor-1", request };

  it("upserts on (userId, domainId) and stamps promotedBy with the actor", async () => {
    await addOrUpdateEligibility(args);
    expect(db.domainEligibility.upsert).toHaveBeenCalledTimes(1);
    const call = db.domainEligibility.upsert.mock.calls[0][0];
    expect(call.where).toEqual({ userId_domainId: { userId: "u1", domainId: "d1" } });
    expect(call.update.level).toBe("P2");
    expect(call.update.promotedBy).toBe("actor-1");
    expect(call.update.promotedAt).toBeInstanceOf(Date);
    expect(call.create).toMatchObject({ userId: "u1", domainId: "d1", level: "P2", promotedBy: "actor-1" });
  });

  it("emits member.eligibility.set with the previous level", async () => {
    db.domainEligibility.findUnique.mockResolvedValue({ level: "P1" });
    await addOrUpdateEligibility({ ...args, cycleId: "c1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "member.eligibility.set",
      entityId: "u1",
      actor: { kind: "member", userId: "actor-1" },
      data: { domainId: "d1", level: "P2", from: "P1" },
      auditMetadata: { cycleId: "c1" },
      request,
    });
  });

  it("emits a null previous level for a first grant, attributed to the system when no actor", async () => {
    await addOrUpdateEligibility({ ...args, actorId: null });
    expect(emit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ actor: { kind: "system" }, data: { domainId: "d1", level: "P2", from: null } }),
    );
  });

  it("emits nothing when the level is unchanged", async () => {
    db.domainEligibility.findUnique.mockResolvedValue({ level: "P2" });
    await addOrUpdateEligibility(args);
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.domainEligibility.upsert.mockRejectedValue(new Error("boom"));
    await expect(addOrUpdateEligibility(args)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { ...db, marker: true };
    await addOrUpdateEligibility(args, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });
});

describe("applyEligibilityWithNotify", () => {
  it("notifies admins after the write with the prior level", async () => {
    db.domainEligibility.findUnique.mockResolvedValue({ level: "P1" });
    await applyEligibilityWithNotify({ userId: "u1", domainId: "d1", level: "P2", actorId: "a" });
    expect(notifyAdminsOfLevelAdvance).toHaveBeenCalledWith({
      userId: "u1",
      domainId: "d1",
      from: "P1",
      to: "P2",
      actorId: "a",
    });
  });

  it("does not notify when the write throws", async () => {
    db.domainEligibility.upsert.mockRejectedValue(new Error("boom"));
    await expect(
      applyEligibilityWithNotify({ userId: "u1", domainId: "d1", level: "P2", actorId: "a" }),
    ).rejects.toThrow("boom");
    expect(notifyAdminsOfLevelAdvance).not.toHaveBeenCalled();
  });
});

describe("removeEligibility", () => {
  beforeEach(() => {
    db.domainEligibility.findUnique.mockResolvedValue({ userId: "u1", domainId: "d1", level: "P3" });
  });

  it("deletes by row id and emits member.eligibility.removed", async () => {
    await removeEligibility({ id: "e1", actorId: "actor-1", request });
    expect(db.domainEligibility.deleteMany).toHaveBeenCalledWith({ where: { id: "e1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "member.eligibility.removed",
      entityId: "u1",
      actor: { kind: "member", userId: "actor-1" },
      data: { domainId: "d1", level: "P3" },
      request,
    });
  });

  it("leaves a row that belongs to someone other than the member named", async () => {
    await removeEligibility({ id: "e1", userId: "someone-else", actorId: "a" });
    expect(db.domainEligibility.deleteMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    await removeEligibility({ id: "e1", userId: "u1", actorId: "a" });
    expect(db.domainEligibility.deleteMany).toHaveBeenCalledOnce();
  });

  it("does nothing for an unknown row", async () => {
    db.domainEligibility.findUnique.mockResolvedValue(null);
    await removeEligibility({ id: "nope", actorId: "a" });
    expect(db.domainEligibility.deleteMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the delete removed no row", async () => {
    db.domainEligibility.deleteMany.mockResolvedValue({ count: 0 });
    await removeEligibility({ id: "e1", actorId: "a" });
    expect(emit).not.toHaveBeenCalled();
  });
});
