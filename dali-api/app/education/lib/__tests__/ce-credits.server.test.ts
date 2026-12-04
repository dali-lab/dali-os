import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  syncCreditForAttendance,
  grantTeachingCredits,
  termForDate,
  revokeManualCredit,
  grantManualCredit,
} from "~/education/lib/ce-credits.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;

// The lib takes a TransactionClient; the mock client doubles as one.
const tx = prisma as never;
const actor = { kind: "member", userId: "ins-1" };
const base = { userId: "user-1", sessionId: "sess-1", sessionDate: new Date("2026-07-01"), actorId: "ins-1" };

beforeEach(() => {
  vi.resetAllMocks();
  (prisma as unknown as { $transaction: unknown }).$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(prisma));
});

describe("syncCreditForAttendance", () => {
  it("grants a credit on Present and emits cecredit.earned", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue(null);
    mockPrisma.term.findFirst.mockResolvedValue({ id: "term-26X" });
    mockPrisma.cECredit.create.mockResolvedValue({ id: "c1" });
    const request = new Request("http://x");

    await syncCreditForAttendance(tx, { ...base, status: "Present", request });

    expect(mockPrisma.cECredit.create).toHaveBeenCalledWith({
      data: { userId: "user-1", termId: "term-26X", sessionId: "sess-1" },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.cecredit.earned",
      entityId: "c1",
      actor,
      data: { userId: "user-1", termId: "term-26X", source: "attendance", sessionId: "sess-1" },
      request,
    });
  });

  it("is idempotent: an existing credit is left alone and nothing is emitted", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue({ id: "c1" });
    await syncCreditForAttendance(tx, { ...base, status: "Present" });
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("revokes the derived row when the mark moves off Present and emits cecredit.lapsed", async () => {
    mockPrisma.cECredit.findMany.mockResolvedValue([{ id: "c1" }]);
    await syncCreditForAttendance(tx, { ...base, status: "Excused" });

    expect(mockPrisma.cECredit.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["c1"] } } });
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.cecredit.lapsed",
      entityId: "c1",
      actor,
      data: { userId: "user-1", sessionId: "sess-1" },
      request: undefined,
    });
  });

  it("emits nothing when un-marking a student who had no credit", async () => {
    mockPrisma.cECredit.findMany.mockResolvedValue([]);
    await syncCreditForAttendance(tx, { ...base, status: null });
    expect(mockPrisma.cECredit.deleteMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("no-ops the grant when no term exists", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue(null);
    mockPrisma.term.findFirst.mockResolvedValue(null);

    await syncCreditForAttendance(tx, { ...base, status: "Present" });

    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("grantTeachingCredits", () => {
  it("creates a credit per instructor and emits cecredit.earned for each", async () => {
    mockPrisma.cECredit.create.mockResolvedValueOnce({ id: "c1" }).mockResolvedValueOnce({ id: "c2" });
    await grantTeachingCredits(tx, {
      userIds: ["i1", "i2"], termId: "t1", offeringId: "o1", offeringTitle: "Git", actorId: "ins-1",
    });
    expect(mockPrisma.cECredit.create.mock.calls[0][0].data).toEqual({
      userId: "i1", termId: "t1", grantedById: "ins-1", reason: "Taught Git",
    });
    expect(vi.mocked(emit).mock.calls.map((c) => [c[1].entityId, (c[1].data as { source: string }).source])).toEqual([
      ["c1", "teaching"],
      ["c2", "teaching"],
    ]);
  });
});

describe("termForDate", () => {
  it("rolls forward to the next term for inter-term-gap dates", async () => {
    // No containing term, then an upcoming one.
    mockPrisma.term.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "term-26F" });

    const term = await termForDate(tx, new Date("2026-08-30"));

    expect(term).toEqual({ id: "term-26F" });
    const secondCall = mockPrisma.term.findFirst.mock.calls[1][0];
    expect(secondCall.where.startDate.gt).toBeInstanceOf(Date);
    expect(secondCall.orderBy).toEqual({ sortKey: "asc" });
  });
});

describe("manual grants", () => {
  const grant = { userId: "user-1", termId: "term-1", reason: " Async check-in ", actorId: "core-1" };

  it("requires a reason", async () => {
    const res = await grantManualCredit({ ...grant, reason: "  " });
    expect(res).toMatchObject({ status: 400 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("404s for an unknown member or term", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-1" });
    expect(await grantManualCredit(grant)).toMatchObject({ status: 404 });
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
  });

  it("creates the credit and emits cecredit.granted with the reason kept to audit metadata", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-1" });
    mockPrisma.cECredit.create.mockResolvedValue({ id: "c9" });
    const request = new Request("http://x");
    expect(await grantManualCredit({ ...grant, request })).toEqual({ ok: true });
    expect(mockPrisma.cECredit.create.mock.calls[0][0].data).toEqual({
      userId: "user-1", termId: "term-1", grantedById: "core-1", reason: "Async check-in",
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.cecredit.granted",
      entityId: "c9",
      actor: { kind: "member", userId: "core-1" },
      data: { userId: "user-1", termId: "term-1" },
      auditTargetId: "user-1",
      request,
      auditMetadata: { reason: "Async check-in" },
    });
  });

  it("emits nothing when the insert throws", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-1" });
    mockPrisma.cECredit.create.mockRejectedValueOnce(new Error("db"));
    await expect(grantManualCredit(grant)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("refuses to revoke attendance-derived rows", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue({
      id: "credit-1",
      sessionId: "sess-1",
      userId: "user-1",
    });

    const res = await revokeManualCredit({ creditId: "credit-1", actorId: "core-1" });

    expect(res).toMatchObject({ status: 400 });
    expect(mockPrisma.cECredit.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("revokes manual rows and emits cecredit.revoked", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue({
      id: "credit-1",
      sessionId: null,
      userId: "user-1",
    });

    const res = await revokeManualCredit({ creditId: "credit-1", actorId: "core-1" });

    expect(res).toEqual({ ok: true });
    expect(mockPrisma.cECredit.delete).toHaveBeenCalledWith({
      where: { id: "credit-1" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.cecredit.revoked",
      entityId: "credit-1",
      actor: { kind: "member", userId: "core-1" },
      data: { userId: "user-1" },
      auditTargetId: "user-1",
      request: undefined,
    });
  });

  it("emits nothing when the revoke throws", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue({ id: "credit-1", sessionId: null, userId: "user-1" });
    mockPrisma.cECredit.delete.mockRejectedValueOnce(new Error("db"));
    await expect(revokeManualCredit({ creditId: "credit-1", actorId: "core-1" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});
