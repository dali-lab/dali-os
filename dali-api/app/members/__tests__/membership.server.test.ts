import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
// promoteToMember delegates eligibility to addOrUpdateEligibility — stub it so
// this test stays focused on the membership upsert behavior.
vi.mock("~/admin/lib/eligibility.server", () => ({
  addOrUpdateEligibility: vi.fn().mockResolvedValue({ id: "e1" }),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { promoteToMember } from "~/members/lib/membership.server";
import { addOrUpdateEligibility } from "~/admin/lib/eligibility.server";

const mockPrisma = prisma as unknown as {
  dALIMember: {
    findUnique: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  (mockPrisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma));
  (mockPrisma as any).dALIMember = {
    findUnique: vi.fn(),
    create: vi.fn().mockResolvedValue({ id: "m1" }),
  };
});

describe("promoteToMember", () => {
  it("creates a DALIMember when none exists", async () => {
    mockPrisma.dALIMember.findUnique.mockResolvedValue(null);
    const res = await promoteToMember({ userId: "u1", actorId: "actor" });
    expect(mockPrisma.dALIMember.create).toHaveBeenCalledWith({
      data: { userId: "u1" },
    });
    expect(res.created).toBe(true);
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "member.created",
      entityId: "u1",
      actor: { kind: "member", userId: "actor" },
      data: { source: "promoted" },
      auditMetadata: { created: false },
      request: undefined,
    });
  });

  it("attributes a promotion with no actor to the system", async () => {
    mockPrisma.dALIMember.findUnique.mockResolvedValue(null);
    await promoteToMember({ userId: "u1", actorId: null });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ actor: { kind: "system" } });
  });

  it("emits nothing when the create throws", async () => {
    mockPrisma.dALIMember.findUnique.mockResolvedValue(null);
    mockPrisma.dALIMember.create.mockRejectedValue(new Error("boom"));
    await expect(promoteToMember({ userId: "u1", actorId: "actor" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    mockPrisma.dALIMember.findUnique.mockResolvedValue(null);
    const tx = { dALIMember: { create: vi.fn() } };
    await promoteToMember({ userId: "u1", actorId: "actor" }, tx as never);
    expect((mockPrisma as any).$transaction).not.toHaveBeenCalled();
    expect(tx.dALIMember.create).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });

  it("is idempotent — no create when the member already exists", async () => {
    mockPrisma.dALIMember.findUnique.mockResolvedValue({ id: "m1" });
    const res = await promoteToMember({ userId: "u1", actorId: "actor" });
    expect(mockPrisma.dALIMember.create).not.toHaveBeenCalled();
    expect(res.created).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it("grants eligibility when a domain + level are given", async () => {
    mockPrisma.dALIMember.findUnique.mockResolvedValue(null);
    await promoteToMember({
      userId: "u1",
      domainId: "d1",
      level: "P1",
      actorId: "actor",
    });
    expect(addOrUpdateEligibility).toHaveBeenCalledWith(
      { userId: "u1", domainId: "d1", level: "P1", actorId: "actor", request: undefined },
      mockPrisma,
    );
  });

  it("skips eligibility when no domain/level given", async () => {
    mockPrisma.dALIMember.findUnique.mockResolvedValue({ id: "m1" });
    await promoteToMember({ userId: "u1", actorId: "actor" });
    expect(addOrUpdateEligibility).not.toHaveBeenCalled();
  });
});
