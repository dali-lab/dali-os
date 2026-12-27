import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ prisma: { expense: { updateMany: vi.fn() }, $transaction: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma: m.prisma }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { emit, memberActor, SYSTEM, type EventTx } from "~/lib/events/emit.server";
import { recordChargeMatch } from "../charge-match.server";

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(m.prisma));
  m.prisma.expense.updateMany.mockResolvedValue({ count: 1 });
});

describe("recordChargeMatch", () => {
  it("links the charge under the caller's guard and emits a member match", async () => {
    const ok = await recordChargeMatch({ expenseId: "e1", chargeId: "ch1", where: { status: "APPROVED" }, actor: memberActor("u1") });
    expect(ok).toBe(true);
    expect(m.prisma.expense.updateMany).toHaveBeenCalledWith({ where: { status: "APPROVED", id: "e1" }, data: { statementChargeId: "ch1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m.prisma, {
      type: "expense.charge.matched",
      entityId: "e1",
      actor: { kind: "member", userId: "u1" },
      data: { chargeId: "ch1", auto: false },
    });
  });

  it("marks a system match as automatic", async () => {
    await recordChargeMatch({ expenseId: "e1", chargeId: "ch1", where: {}, actor: SYSTEM });
    expect(emit).toHaveBeenCalledWith(m.prisma, expect.objectContaining({ actor: { kind: "system" }, data: { chargeId: "ch1", auto: true } }));
  });

  it("emits nothing when the guard matched no row", async () => {
    m.prisma.expense.updateMany.mockResolvedValue({ count: 0 });
    expect(await recordChargeMatch({ expenseId: "e1", chargeId: "ch1", where: {}, actor: SYSTEM })).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    m.prisma.expense.updateMany.mockRejectedValue(new Error("db"));
    await expect(recordChargeMatch({ expenseId: "e1", chargeId: "ch1", where: {}, actor: SYSTEM })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("runs inside a transaction the caller passes instead of opening one", async () => {
    const tx = { expense: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) } } as unknown as EventTx;
    await recordChargeMatch({ expenseId: "e1", chargeId: "ch1", where: {}, actor: SYSTEM }, tx);
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "expense.charge.matched" }));
  });
});
