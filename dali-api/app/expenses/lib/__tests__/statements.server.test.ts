import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: {
    expenseCard: { findUnique: vi.fn() },
    cardStatementCharge: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), deleteMany: vi.fn(), createManyAndReturn: vi.fn(), update: vi.fn() },
    expense: { findMany: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/db.server", () => ({ prisma: m.prisma }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import type { ExpenseViewer } from "../access";
import { emit } from "~/lib/events/emit.server";
import { ExpenseError } from "../errors";
import { importStatement, latestImportBatch, listCharges, undoStatementImport } from "../statements.server";

const viewer = (over: Partial<ExpenseViewer> = {}): ExpenseViewer => ({ userId: "u", isCore: false, isStaff: false, ownedCardIds: [], ...over });
const owner = viewer({ ownedCardIds: ["c1"] });
const map = { date: "Date", merchant: "Description", amount: "Amount" };
const csv = (...lines: string[]) => ["Date,Description,Amount", ...lines].join("\n");
const dec = (s: string) => ({ toString: () => s });
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof ExpenseError ? e.code : `other:${(e as Error).message}`;
  }
};

const stored = (id: string, merchant: string, amount: string, day = "2026-11-18") => ({
  id,
  cardId: "c1",
  merchant,
  amount: dec(amount),
  postedAt: new Date(`${day}T00:00:00Z`),
});

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(m.prisma));
  m.prisma.expenseCard.findUnique.mockResolvedValue({ id: "c1" });
  m.prisma.cardStatementCharge.createManyAndReturn.mockImplementation(async ({ data }: { data: unknown[] }) =>
    data.map((_, i) => stored(`n${i}`, "X", "1.00")),
  );
  m.prisma.expense.findMany.mockResolvedValue([]);
  m.prisma.expense.updateMany.mockResolvedValue({ count: 1 });
  m.prisma.cardStatementCharge.findMany.mockResolvedValue([]);
});

describe("importStatement", () => {
  it("is limited to the card owner and Core", async () => {
    expect(await code(importStatement(viewer(), "c1", csv("11/17/2026,A,1.00"), map))).toBe("forbidden");
    expect(await code(importStatement(viewer({ ownedCardIds: ["c2"] }), "c1", csv("11/17/2026,A,1.00"), map))).toBe("forbidden");
    expect(m.prisma.cardStatementCharge.createManyAndReturn).not.toHaveBeenCalled();
  });
  it("rejects a missing card and an unreadable file", async () => {
    m.prisma.expenseCard.findUnique.mockResolvedValue(null);
    expect(await code(importStatement(owner, "c1", csv("11/17/2026,A,1.00"), map))).toBe("not_found");
    m.prisma.expenseCard.findUnique.mockResolvedValue({ id: "c1" });
    expect(await code(importStatement(owner, "c1", csv("nope,A,1.00"), map))).toBe("invalid");
    expect(await code(importStatement(owner, "c1", "a,b\n1,2", map))).toBe("invalid");
  });
  it("stores new rows with fingerprints and skips known ones", async () => {
    const first = csv("11/17/2026,A,1.00", "11/18/2026,B,2.00");
    let fingerprints: string[] = [];
    m.prisma.cardStatementCharge.createManyAndReturn.mockImplementationOnce(async ({ data }: { data: { fingerprint: string }[] }) => {
      fingerprints = data.map((d) => d.fingerprint);
      return data.map((_, i) => stored(`n${i}`, "X", "1.00"));
    });
    const r1 = await importStatement(owner, "c1", first, map);
    expect(r1).toMatchObject({ imported: 2, skipped: 0 });
    expect(m.prisma.cardStatementCharge.createManyAndReturn.mock.calls[0][0]).toMatchObject({ skipDuplicates: true });

    m.prisma.cardStatementCharge.findMany.mockResolvedValueOnce(fingerprints.map((fingerprint) => ({ fingerprint })));
    m.prisma.cardStatementCharge.createManyAndReturn.mockClear();
    const r2 = await importStatement(owner, "c1", first, map);
    expect(r2).toMatchObject({ imported: 0, skipped: 2 });
    expect(m.prisma.cardStatementCharge.createManyAndReturn.mock.calls[0][0].data).toEqual([]);
  });
  it("keeps identical rows in one file as separate charges", async () => {
    await importStatement(owner, "c1", csv("11/17/2026,A,1.00", "11/17/2026,A,1.00"), map);
    const data = m.prisma.cardStatementCharge.createManyAndReturn.mock.calls[0][0].data;
    expect(data).toHaveLength(2);
    expect(data[0].fingerprint).not.toBe(data[1].fingerprint);
  });
  it("tags every new charge with one batch id and returns it", async () => {
    const r = await importStatement(owner, "c1", csv("11/17/2026,A,1.00", "11/18/2026,B,2.00"), map);
    const data = m.prisma.cardStatementCharge.createManyAndReturn.mock.calls[0][0].data;
    expect(data[0].importBatchId).toEqual(expect.any(String));
    expect(data[1].importBatchId).toBe(data[0].importBatchId);
    expect(r.batchId).toBe(data[0].importBatchId);
  });
  it("returns no batch when nothing was new", async () => {
    m.prisma.cardStatementCharge.createManyAndReturn.mockResolvedValueOnce([]);
    expect((await importStatement(owner, "c1", csv("11/17/2026,A,1.00"), map)).batchId).toBeNull();
  });
  it("leaves out pending rows and counts them", async () => {
    const file = "Date,Description,Amount,Status\n11/17/2026,A,1.00,Posted\n11/18/2026,B,2.00,Pending";
    const r = await importStatement(owner, "c1", file, { ...map, status: "Status" });
    const data = m.prisma.cardStatementCharge.createManyAndReturn.mock.calls[0][0].data;
    expect(data.map((d: { merchant: string }) => d.merchant)).toEqual(["A"]);
    expect(r).toMatchObject({ imported: 1, skippedPending: 1 });
  });
  it("accepts a file that is all pending rows", async () => {
    m.prisma.cardStatementCharge.createManyAndReturn.mockResolvedValueOnce([]);
    const r = await importStatement(owner, "c1", "Date,Description,Amount,Status\n11/18/2026,B,2.00,PENDING", { ...map, status: "Status" });
    expect(r).toMatchObject({ imported: 0, skippedPending: 1 });
  });
  it("rejects a status column that isn't in the file", async () => {
    expect(await code(importStatement(owner, "c1", csv("11/17/2026,A,1.00"), { ...map, status: "State" }))).toBe("invalid");
  });
  it("converts amounts to exact decimal strings", async () => {
    await importStatement(owner, "c1", csv('11/17/2026,A,"$1,234.50"', "11/18/2026,B,(12.05)"), map);
    const data = m.prisma.cardStatementCharge.createManyAndReturn.mock.calls[0][0].data;
    expect(data.map((d: { amount: string }) => d.amount)).toEqual(["1234.50", "-12.05"]);
    expect(data[0]).toMatchObject({ cardId: "c1", importedById: "u" });
  });
  it("reports row errors alongside the import", async () => {
    const r = await importStatement(owner, "c1", csv("bad,A,1.00", "11/17/2026,B,1.00"), map);
    expect(r.imported).toBe(1);
    expect(r.errors).toHaveLength(1);
  });
  it("links a refund to the original charge", async () => {
    m.prisma.cardStatementCharge.createManyAndReturn.mockResolvedValue([stored("ref", "STAPLES", "-25.00", "2026-11-15")]);
    m.prisma.cardStatementCharge.findMany.mockImplementation(async (args: { where: { amount?: unknown } }) =>
      args.where.amount ? [stored("orig", "Staples #55", "25.00", "2026-11-10")] : [],
    );
    await importStatement(owner, "c1", csv("11/15/2026,STAPLES,-25.00"), map);
    expect(m.prisma.cardStatementCharge.update).toHaveBeenCalledWith({ where: { id: "ref" }, data: { refundOfChargeId: "orig" } });
  });
  it("auto-matches approved staff card expenses and reports the counts", async () => {
    m.prisma.cardStatementCharge.findMany.mockImplementation(async (args: { where: { expense?: unknown; fingerprint?: unknown } }) =>
      args.where.expense ? [stored("ch1", "GNOMON COPY HANOVER", "36.87"), stored("ch2", "UNKNOWN", "9.99", "2026-11-01")] : [],
    );
    m.prisma.expense.findMany.mockResolvedValue([
      {
        id: "e1",
        cardId: "c1",
        merchant: "Gnomon Copy",
        purchasedAt: new Date("2026-11-17T00:00:00Z"),
        total: dec("36.87"),
        extraction: null,
      },
      { id: "e2", cardId: "c1", merchant: "Lost Co", purchasedAt: new Date("2026-10-01T00:00:00Z"), total: dec("5.00"), extraction: null },
    ]);
    const r = await importStatement(owner, "c1", csv("11/18/2026,GNOMON COPY HANOVER,36.87"), map);
    expect(m.prisma.expense.updateMany).toHaveBeenCalledWith({
      where: { id: "e1", status: { in: ["SUBMITTED", "APPROVED"] }, statementChargeId: null },
      data: { statementChargeId: "ch1" },
    });
    expect(m.prisma.expense.findMany.mock.calls[0][0].where).toMatchObject({ cardId: "c1", paidWith: "STAFF_CARD", status: { in: ["SUBMITTED", "APPROVED"] }, statementChargeId: null });
    expect(r).toMatchObject({ matched: 1, needsReceipt: 1, notOnStatement: 1, ambiguous: 0 });
  });
  it("counts ambiguity instead of matching", async () => {
    m.prisma.cardStatementCharge.findMany.mockImplementation(async (args: { where: { expense?: unknown } }) =>
      args.where.expense ? [stored("ch1", "GNOMON COPY", "36.87")] : [],
    );
    const e = (id: string) => ({ id, cardId: "c1", merchant: "Gnomon Copy", purchasedAt: new Date("2026-11-17T00:00:00Z"), total: dec("36.87"), extraction: null });
    m.prisma.expense.findMany.mockResolvedValue([e("e1"), e("e2")]);
    const r = await importStatement(owner, "c1", csv("11/18/2026,GNOMON COPY,36.87"), map);
    expect(m.prisma.expense.updateMany).not.toHaveBeenCalled();
    expect(r).toMatchObject({ matched: 0, ambiguous: 1, needsReceipt: 1, notOnStatement: 2 });
  });
  it("skips a match another import claimed first", async () => {
    m.prisma.cardStatementCharge.findMany.mockImplementation(async (args: { where: { expense?: unknown } }) =>
      args.where.expense ? [stored("ch1", "GNOMON COPY", "36.87")] : [],
    );
    m.prisma.expense.findMany.mockResolvedValue([
      { id: "e1", cardId: "c1", merchant: "Gnomon Copy", purchasedAt: new Date("2026-11-17T00:00:00Z"), total: dec("36.87"), extraction: null },
    ]);
    m.prisma.expense.updateMany.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }));
    const r = await importStatement(owner, "c1", csv("11/18/2026,GNOMON COPY,36.87"), map);
    expect(r.matched).toBe(0);
  });
});

describe("listCharges", () => {
  it("is limited to the card owner and Core", async () => {
    expect(await code(listCharges(viewer(), "c1"))).toBe("forbidden");
  });
  it("derives match state and filters by it", async () => {
    m.prisma.cardStatementCharge.findMany.mockResolvedValue([
      { ...stored("a", "A", "5.00"), expense: { id: "e1" }, rawRow: {} },
      { ...stored("b", "B", "6.00"), expense: null, rawRow: {} },
      { ...stored("c", "C", "-7.00"), expense: null, rawRow: {} },
    ]);
    const all = await listCharges(owner, "c1");
    expect(all.map((c) => c.state)).toEqual(["matched", "needs_receipt", "refund"]);
    expect(all.map((c) => c.canReview)).toEqual([false, false, false]);
    expect(all.every((c) => !("rawRow" in c))).toBe(true);
    expect((await listCharges(owner, "c1", { state: "needs_receipt" })).map((c) => c.id)).toEqual(["b"]);
  });
});

describe("waiting charges", () => {
  const withExpense = (status: string, extra = {}) => ({
    ...stored("w", "W", "5.00"),
    rawRow: {},
    expense: { id: "e1", merchant: "W", submitterId: "filer", status, paidWith: "STAFF_CARD", cardId: "c1", ...extra },
  });

  it("calls a charge waiting while its expense is filed but not reviewed", async () => {
    m.prisma.cardStatementCharge.findMany.mockResolvedValue([withExpense("SUBMITTED"), withExpense("APPROVED")]);
    const all = await listCharges(owner, "c1");
    expect(all.map((c) => c.state)).toEqual(["waiting", "matched"]);
    expect((await listCharges(owner, "c1", { state: "waiting" })).map((c) => c.state)).toEqual(["waiting"]);
  });
  it("marks a waiting charge for the person who can review it", async () => {
    m.prisma.cardStatementCharge.findMany.mockResolvedValue([withExpense("SUBMITTED")]);
    expect((await listCharges(owner, "c1"))[0].canReview).toBe(true);
    expect((await listCharges(viewer({ userId: "filer", ownedCardIds: ["c1"] }), "c1"))[0].canReview).toBe(false);
    expect((await listCharges(viewer({ isCore: true }), "c1"))[0].canReview).toBe(false);
    expect((await listCharges(viewer({ isStaff: true, isCore: true }), "c1"))[0].canReview).toBe(true);
  });
  it("links a filed expense to its charge on import", async () => {
    m.prisma.cardStatementCharge.findMany.mockImplementation(async (args: { where: { expense?: unknown } }) =>
      args.where.expense ? [stored("ch1", "GNOMON COPY", "36.87")] : [],
    );
    m.prisma.expense.findMany.mockResolvedValue([
      { id: "e1", cardId: "c1", merchant: "Gnomon Copy", purchasedAt: new Date("2026-11-17T00:00:00Z"), total: dec("36.87"), extraction: null },
    ]);
    const r = await importStatement(owner, "c1", csv("11/18/2026,GNOMON COPY,36.87"), map);
    expect(m.prisma.expense.updateMany.mock.calls[0][0].where.status).toEqual({ in: ["SUBMITTED", "APPROVED"] });
    expect(r.matched).toBe(1);
  });
});

describe("undoStatementImport", () => {
  beforeEach(() => m.prisma.cardStatementCharge.deleteMany.mockResolvedValue({ count: 3 }));

  it("is limited to the card owner and Core", async () => {
    expect(await code(undoStatementImport(viewer(), "c1", "b1"))).toBe("forbidden");
    expect(await code(undoStatementImport(viewer({ ownedCardIds: ["c2"] }), "c1", "b1"))).toBe("forbidden");
    expect(m.prisma.cardStatementCharge.deleteMany).not.toHaveBeenCalled();
    expect(await code(undoStatementImport(viewer({ isCore: true }), "c1", "b1"))).toBe("ok");
  });
  it("deletes only that batch on that card and reports the count", async () => {
    expect(await undoStatementImport(owner, "c1", "b1")).toEqual({ removed: 3 });
    expect(m.prisma.cardStatementCharge.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { cardId: "c1", importBatchId: "b1" } });
    expect(m.prisma.expense.updateMany).not.toHaveBeenCalled();
  });
  it("says so when the batch isn't there", async () => {
    m.prisma.cardStatementCharge.deleteMany.mockResolvedValue({ count: 0 });
    expect(await code(undoStatementImport(owner, "c1", "gone"))).toBe("not_found");
    expect(emit).not.toHaveBeenCalled();
  });
  it("rejects a missing card", async () => {
    m.prisma.expenseCard.findUnique.mockResolvedValue(null);
    expect(await code(undoStatementImport(owner, "c1", "b1"))).toBe("not_found");
  });
  it("emits an undone event against the card", async () => {
    await undoStatementImport(owner, "c1", "b1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(m.prisma, {
      type: "expense.statement.undone",
      entityId: "c1",
      actor: { kind: "member", userId: "u" },
      data: { removed: 3 },
    });
  });
});

describe("latestImportBatch", () => {
  it("returns the newest batch with its size", async () => {
    const importedAt = new Date("2026-12-01T00:00:00Z");
    m.prisma.cardStatementCharge.findFirst.mockResolvedValue({ importBatchId: "b2", importedAt });
    m.prisma.cardStatementCharge.count.mockResolvedValue(4);
    expect(await latestImportBatch("c1")).toEqual({ id: "b2", count: 4, importedAt });
    expect(m.prisma.cardStatementCharge.findFirst.mock.calls[0][0]).toMatchObject({ where: { cardId: "c1", importBatchId: { not: null } }, orderBy: { importedAt: "desc" } });
    expect(m.prisma.cardStatementCharge.count).toHaveBeenCalledWith({ where: { cardId: "c1", importBatchId: "b2" } });
  });
  it("is null when nothing was imported with a batch", async () => {
    m.prisma.cardStatementCharge.findFirst.mockResolvedValue(null);
    expect(await latestImportBatch("c1")).toBeNull();
  });
});

describe("importStatement events", () => {
  it("emits one import event against the card", async () => {
    await importStatement(owner, "c1", csv("11/17/2026,A,1.00", "11/18/2026,B,2.00"), map);
    expect(emit).toHaveBeenCalledExactlyOnceWith(m.prisma, {
      type: "expense.statement.imported",
      entityId: "c1",
      actor: { kind: "member", userId: "u" },
      data: { imported: 2, skipped: 0 },
    });
  });

  it("emits nothing when every row was already imported", async () => {
    m.prisma.cardStatementCharge.findMany.mockResolvedValueOnce([]);
    m.prisma.cardStatementCharge.createManyAndReturn.mockResolvedValueOnce([]);
    await importStatement(owner, "c1", csv("11/17/2026,A,1.00"), map);
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the import is refused or the insert throws", async () => {
    await code(importStatement(viewer(), "c1", csv("11/17/2026,A,1.00"), map));
    m.prisma.cardStatementCharge.createManyAndReturn.mockRejectedValueOnce(new Error("db"));
    await code(importStatement(owner, "c1", csv("11/17/2026,A,1.00"), map));
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits a system match for each charge the import links", async () => {
    m.prisma.cardStatementCharge.findMany.mockImplementation(async (args: { where: { expense?: unknown } }) =>
      args.where.expense ? [stored("ch1", "GNOMON COPY", "36.87")] : [],
    );
    m.prisma.expense.findMany.mockResolvedValue([
      { id: "e1", cardId: "c1", merchant: "Gnomon Copy", purchasedAt: new Date("2026-11-17T00:00:00Z"), total: dec("36.87"), extraction: null },
    ]);
    await importStatement(owner, "c1", csv("11/18/2026,GNOMON COPY,36.87"), map);
    expect(emit).toHaveBeenCalledWith(m.prisma, {
      type: "expense.charge.matched",
      entityId: "e1",
      actor: { kind: "system" },
      data: { chargeId: "ch1", auto: true },
    });
  });

  it("emits no match when another import claimed the expense first", async () => {
    m.prisma.cardStatementCharge.findMany.mockImplementation(async (args: { where: { expense?: unknown } }) =>
      args.where.expense ? [stored("ch1", "GNOMON COPY", "36.87")] : [],
    );
    m.prisma.expense.findMany.mockResolvedValue([
      { id: "e1", cardId: "c1", merchant: "Gnomon Copy", purchasedAt: new Date("2026-11-17T00:00:00Z"), total: dec("36.87"), extraction: null },
    ]);
    m.prisma.expense.updateMany.mockResolvedValueOnce({ count: 0 });
    await importStatement(owner, "c1", csv("11/18/2026,GNOMON COPY,36.87"), map);
    expect(emit).not.toHaveBeenCalledWith(m.prisma, expect.objectContaining({ type: "expense.charge.matched" }));
  });
});
