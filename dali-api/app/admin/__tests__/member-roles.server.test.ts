import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/core-cycle.server", () => ({ coreCycleTermIds: vi.fn().mockResolvedValue(["t1", "t2"]) }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { grantCoreTitle, revokeCoreTitle, setLegacyRoles } from "../lib/member-roles.server";

const db = prisma as any;
const request = new Request("http://x");
const ctx = { actorId: "admin", request };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.adminMembership = {
    findUnique: vi.fn().mockResolvedValue(null),
    upsert: vi.fn(),
    deleteMany: vi.fn(),
    updateMany: vi.fn(),
  };
  db.coreAssignment = {
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    createMany: vi.fn(),
    deleteMany: vi.fn(),
  };
});

describe("grantCoreTitle", () => {
  it("creates the missing terms and emits one role change", async () => {
    db.coreAssignment.findMany.mockResolvedValue([{ termId: "t1" }]);
    const out = await grantCoreTitle({ ...ctx, userId: "u1", leadTitle: null, termIds: ["t1", "t2"] });
    expect(db.coreAssignment.createMany).toHaveBeenCalledWith({ data: [{ userId: "u1", termId: "t2", leadTitle: null }] });
    expect(out).toEqual({ created: 1, coveredTermIds: ["t1"] });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "member.role.changed",
      entityId: "u1",
      actor: { kind: "member", userId: "admin" },
      data: { before: [], after: ["Core"] },
      auditMetadata: { targetUserId: "u1" },
      request,
    });
  });

  it("is silent when every term is already covered", async () => {
    db.coreAssignment.findMany.mockResolvedValue([{ termId: "t1" }, { termId: "t2" }]);
    await grantCoreTitle({ ...ctx, userId: "u1", leadTitle: "PM", termIds: ["t1", "t2"] });
    expect(db.coreAssignment.createMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.coreAssignment.createMany.mockRejectedValue(new Error("boom"));
    await expect(grantCoreTitle({ ...ctx, userId: "u1", leadTitle: null, termIds: ["t1"] })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits with the system actor's passed transaction when one is given", async () => {
    const tx = { ...db };
    await grantCoreTitle({ actorId: "hirer", userId: "u1", leadTitle: null, termIds: ["t1"] }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ actor: { kind: "member", userId: "hirer" } }));
  });
});

describe("revokeCoreTitle", () => {
  it("deletes across the cycle and emits the removed title", async () => {
    await revokeCoreTitle({ ...ctx, userId: "u1", leadTitle: "PM", termIds: ["t1", "t2"] });
    expect(db.coreAssignment.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", leadTitle: "PM", termId: { in: ["t1", "t2"] } },
    });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { before: ["Core: PM"], after: [] } });
  });
});

describe("setLegacyRoles", () => {
  const base = { ...ctx, userId: "u1", termId: "t1" };

  it("grants Admin and Hiring Lead across the cycle and emits the change", async () => {
    const out = await setLegacyRoles({ ...base, roles: ["Admin", "HiringLead"] });
    expect(db.adminMembership.upsert).toHaveBeenCalled();
    expect(db.coreAssignment.createMany).toHaveBeenCalledWith({
      data: [
        { userId: "u1", termId: "t1", leadTitle: "Hiring Lead" },
        { userId: "u1", termId: "t2", leadTitle: "Hiring Lead" },
      ],
    });
    expect(out).toEqual({ hadHiringLead: false });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      type: "member.role.changed",
      data: { before: [], after: ["Admin", "HiringLead"] },
    });
  });

  it("removes roles that are no longer wanted", async () => {
    db.adminMembership.findUnique.mockResolvedValue({ id: "a" });
    db.coreAssignment.findFirst.mockResolvedValue({ id: "c" });
    const out = await setLegacyRoles({ ...base, roles: [] });
    expect(db.adminMembership.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
    expect(db.coreAssignment.deleteMany).toHaveBeenCalled();
    expect(out).toEqual({ hadHiringLead: true });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { before: ["Admin", "HiringLead"], after: [] } });
  });

  it("emits nothing when the desired set equals the current one", async () => {
    db.adminMembership.findUnique.mockResolvedValue({ id: "a" });
    await setLegacyRoles({ ...base, roles: ["Admin"] });
    expect(emit).not.toHaveBeenCalled();
  });
});
