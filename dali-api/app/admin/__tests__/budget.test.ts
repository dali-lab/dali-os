import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
// The expense seam is exercised on its own in the reconcile tests — here we
// stub it so the budget merge/PATEO/grouping logic is tested in isolation.
vi.mock("~/admin/lib/payroll-reconcile.server", () => ({
  computeExpensesByProjectChartTerm: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { computeExpensesByProjectChartTerm } from "~/admin/lib/payroll-reconcile.server";
import {
  getBudgetData,
  upsertRevenue,
  deleteEntry,
  updateChartString,
  upsertNote,
  updateProjectType,
  PATEO_EFFECTIVE_RATE,
} from "~/admin/lib/budget";

const TERM = "term-25f";

type EntryStub = {
  id: string;
  projectId: string | null;
  chartString: string;
  termId: string;
  revenue: number;
  projectType: string | null;
};

function setup(opts: {
  entries?: EntryStub[];
  notes?: Array<{ id: string; projectId: string | null; chartString: string; note: string }>;
  expenses?: Array<{ projectId: string | null; chartString: string; earnings: number }>;
  projects?: Array<{ id: string; name: string }>;
}) {
  (prisma.budgetEntry.findMany as any).mockResolvedValue(opts.entries ?? []);
  (prisma.budgetNote.findMany as any).mockResolvedValue(opts.notes ?? []);
  (prisma.project.findMany as any).mockResolvedValue(opts.projects ?? []);
  vi.mocked(computeExpensesByProjectChartTerm).mockResolvedValue(opts.expenses ?? []);
}

const BY = { userId: "admin-1" };
const ACTOR = { kind: "member", userId: "admin-1" };

beforeEach(() => {
  vi.clearAllMocks();
  (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(prisma));
});

describe("getBudgetData — PATEO adjustment", () => {
  it("scales revenue ONLY for DALI PATEO; other types pass through", async () => {
    setup({
      projects: [
        { id: "p1", name: "Alpha" },
        { id: "p2", name: "Beta" },
        { id: "p3", name: "Gamma" },
        { id: "p4", name: "Delta" },
      ],
      entries: [
        { id: "e1", projectId: "p1", chartString: "cs-1", termId: TERM, revenue: 1000, projectType: "DALI PATEO" },
        { id: "e2", projectId: "p2", chartString: "cs-2", termId: TERM, revenue: 1000, projectType: "Other PATEO" },
        { id: "e3", projectId: "p3", chartString: "cs-3", termId: TERM, revenue: 1000, projectType: "DALI GL" },
        { id: "e4", projectId: "p4", chartString: "cs-4", termId: TERM, revenue: 1000, projectType: null },
      ],
    });

    const data = await getBudgetData(TERM);
    const byProject = Object.fromEntries(
      data.groups.map((g) => [g.projectName, g.rows[0]]),
    );

    // DALI PATEO: 1000 * PATEO_EFFECTIVE_RATE
    expect(byProject["Alpha"].adjustedRevenue).toBeCloseTo(1000 * PATEO_EFFECTIVE_RATE, 2);
    expect(byProject["Alpha"].isPateo).toBe(true);
    // Everything else: unscaled.
    expect(byProject["Beta"].adjustedRevenue).toBe(1000);
    expect(byProject["Gamma"].adjustedRevenue).toBe(1000);
    expect(byProject["Delta"].adjustedRevenue).toBe(1000);
    expect(byProject["Beta"].isPateo).toBe(false);
  });

  it("the constant carries the documented provenance value", () => {
    expect(PATEO_EFFECTIVE_RATE).toBeCloseTo(1.47625 / 1.635, 10);
    expect(PATEO_EFFECTIVE_RATE).toBeCloseTo(0.9029, 3);
  });
});

describe("getBudgetData — merge of revenue + expense", () => {
  it("produces both-sided, revenue-only, and expense-only rows", async () => {
    setup({
      projects: [
        { id: "p1", name: "Alpha" },
        { id: "p2", name: "Beta" },
      ],
      entries: [
        // both: has revenue AND an expense
        { id: "e1", projectId: "p1", chartString: "cs-both", termId: TERM, revenue: 500, projectType: "DALI GL" },
        // revenue-only: no matching expense
        { id: "e2", projectId: "p2", chartString: "cs-rev", termId: TERM, revenue: 300, projectType: "DALI GL" },
      ],
      expenses: [
        { projectId: "p1", chartString: "cs-both", earnings: 200 },
        // expense-only: no budget entry (attributes to project p1)
        { projectId: "p1", chartString: "cs-exp", earnings: 150 },
      ],
    });

    const data = await getBudgetData(TERM);
    const alpha = data.groups.find((g) => g.projectName === "Alpha")!;
    const both = alpha.rows.find((r) => r.chartString === "cs-both")!;
    const exp = alpha.rows.find((r) => r.chartString === "cs-exp")!;
    const beta = data.groups.find((g) => g.projectName === "Beta")!;
    const rev = beta.rows.find((r) => r.chartString === "cs-rev")!;

    expect(both.revenue).toBe(500);
    expect(both.expense).toBe(200);
    expect(both.net).toBe(300);
    expect(both.entryId).toBe("e1");

    expect(rev.revenue).toBe(300);
    expect(rev.expense).toBe(0);
    expect(rev.net).toBe(300);

    expect(exp.revenue).toBe(0);
    expect(exp.expense).toBe(150);
    expect(exp.net).toBe(-150);
    expect(exp.entryId).toBeNull();
  });

  it("groups null-project expense lines into the non-project bucket, sorted last", async () => {
    setup({
      projects: [{ id: "p1", name: "Alpha" }],
      expenses: [
        { projectId: "p1", chartString: "cs-p1", earnings: 100 },
        { projectId: null, chartString: "cs-core", earnings: 40 },
        { projectId: null, chartString: "cs-ext", earnings: 60 },
      ],
    });

    const data = await getBudgetData(TERM);
    expect(data.groups).toHaveLength(2);
    // Non-project bucket is always last.
    const last = data.groups[data.groups.length - 1];
    expect(last.projectId).toBeNull();
    expect(last.rows).toHaveLength(2);
    expect(last.totalExpense).toBe(100);
  });

  it("attaches notes to the matching (projectId, chartString) row, including null-project", async () => {
    setup({
      projects: [{ id: "p1", name: "Alpha" }],
      entries: [
        { id: "e1", projectId: "p1", chartString: "cs-1", termId: TERM, revenue: 100, projectType: null },
      ],
      notes: [
        { id: "n1", projectId: "p1", chartString: "cs-1", note: "budgeted line" },
        { id: "n2", projectId: null, chartString: "cs-core", note: "lab overhead" },
      ],
      expenses: [{ projectId: null, chartString: "cs-core", earnings: 10 }],
    });

    const data = await getBudgetData(TERM);
    const alphaRow = data.groups.find((g) => g.projectId === "p1")!.rows[0];
    const bucketRow = data.groups.find((g) => g.projectId === null)!.rows[0];
    expect(alphaRow.note).toBe("budgeted line");
    expect(alphaRow.noteId).toBe("n1");
    expect(bucketRow.note).toBe("lab overhead");
  });
});

describe("getBudgetData — totals", () => {
  it("computes per-group and grand totals", async () => {
    setup({
      projects: [
        { id: "p1", name: "Alpha" },
        { id: "p2", name: "Beta" },
      ],
      entries: [
        { id: "e1", projectId: "p1", chartString: "cs-1", termId: TERM, revenue: 1000, projectType: "DALI PATEO" },
        { id: "e2", projectId: "p1", chartString: "cs-2", termId: TERM, revenue: 500, projectType: "DALI GL" },
        { id: "e3", projectId: "p2", chartString: "cs-3", termId: TERM, revenue: 800, projectType: "DALI GL" },
      ],
      expenses: [
        { projectId: "p1", chartString: "cs-1", earnings: 300 },
        { projectId: "p2", chartString: "cs-3", earnings: 900 },
      ],
    });

    const data = await getBudgetData(TERM);
    const alpha = data.groups.find((g) => g.projectName === "Alpha")!;
    const beta = data.groups.find((g) => g.projectName === "Beta")!;

    const alphaAdj = 1000 * PATEO_EFFECTIVE_RATE + 500;
    expect(alpha.totalRevenue).toBe(1500);
    expect(alpha.totalAdjustedRevenue).toBeCloseTo(alphaAdj, 2);
    expect(alpha.totalExpense).toBe(300);
    expect(alpha.totalNet).toBeCloseTo(alphaAdj - 300, 2);

    expect(beta.totalNet).toBe(800 - 900); // -100

    expect(data.grandTotalRevenue).toBe(2300);
    expect(data.grandTotalAdjustedRevenue).toBeCloseTo(alphaAdj + 800, 2);
    expect(data.grandTotalExpense).toBe(1200);
    expect(data.grandTotalNet).toBeCloseTo(alphaAdj + 800 - 1200, 2);
  });

  it("returns zeroed totals and no groups for an empty term (no throw)", async () => {
    setup({});
    const data = await getBudgetData(TERM);
    expect(data.groups).toHaveLength(0);
    expect(data.grandTotalRevenue).toBe(0);
    expect(data.grandTotalAdjustedRevenue).toBe(0);
    expect(data.grandTotalExpense).toBe(0);
    expect(data.grandTotalNet).toBe(0);
  });
});

describe("mutation helpers — null-project findFirst-before-write", () => {
  it("upsertRevenue creates when no null-project row exists (findFirst, no upsert)", async () => {
    (prisma.budgetEntry.findFirst as any).mockResolvedValue(null);
    (prisma.budgetEntry.create as any).mockResolvedValue({ id: "e-new" });
    expect(await upsertRevenue({ projectId: null, chartString: "cs-core", termId: TERM }, 250, BY)).toBeNull();

    expect(prisma.budgetEntry.findFirst).toHaveBeenCalledWith({
      where: { projectId: null, chartString: "cs-core", termId: TERM },
    });
    expect(prisma.budgetEntry.create).toHaveBeenCalledWith({
      data: { projectId: null, chartString: "cs-core", termId: TERM, revenue: 250 },
    });
    expect(prisma.budgetEntry.upsert).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "budget.entry.revenue_set",
      entityId: "e-new",
      actor: ACTOR,
      data: { projectId: null, chartString: "cs-core", termId: TERM, before: null, after: 250 },
    });
  });

  it("upsertRevenue updates the existing null-project row (dedupes — no second create)", async () => {
    (prisma.budgetEntry.findFirst as any).mockResolvedValue({ id: "e-null", revenue: 100 });
    expect(await upsertRevenue({ projectId: null, chartString: "cs-core", termId: TERM }, 999, BY)).toBe(100);

    expect(prisma.budgetEntry.update).toHaveBeenCalledWith({
      where: { id: "e-null" },
      data: { revenue: 999 },
    });
    expect(prisma.budgetEntry.create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({
      type: "budget.entry.revenue_set",
      entityId: "e-null",
      data: expect.objectContaining({ before: 100, after: 999 }),
    }));
  });

  it("upsertRevenue emits nothing when the write throws", async () => {
    (prisma.budgetEntry.findFirst as any).mockResolvedValue({ id: "e1", revenue: 1 });
    (prisma.budgetEntry.update as any).mockRejectedValueOnce(new Error("db"));
    await expect(upsertRevenue({ projectId: "p1", chartString: "cs", termId: TERM }, 5, BY)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("deleteEntry removes the row and emits it with its key", async () => {
    (prisma.budgetEntry.delete as any).mockResolvedValue({ id: "e1", projectId: "p1", chartString: "cs-1", termId: TERM });
    await deleteEntry("e1", BY);
    expect(prisma.budgetEntry.delete).toHaveBeenCalledWith({ where: { id: "e1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "budget.entry.deleted",
      entityId: "e1",
      actor: ACTOR,
      data: { projectId: "p1", chartString: "cs-1", termId: TERM },
    });
  });

  it("deleteEntry emits nothing when the row is gone", async () => {
    (prisma.budgetEntry.delete as any).mockRejectedValueOnce(new Error("not found"));
    await expect(deleteEntry("e1", BY)).rejects.toThrow("not found");
    expect(emit).not.toHaveBeenCalled();
  });

  it("updateProjectType creates an entry (revenue 0) when none exists yet", async () => {
    (prisma.budgetEntry.findFirst as any).mockResolvedValue(null);
    (prisma.budgetEntry.create as any).mockResolvedValue({ id: "e-new" });
    await updateProjectType({ projectId: "p1", chartString: "cs-1", termId: TERM }, "DALI PATEO", BY);
    expect(prisma.budgetEntry.create).toHaveBeenCalledWith({
      data: { projectId: "p1", chartString: "cs-1", termId: TERM, revenue: 0, projectType: "DALI PATEO" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "budget.entry.project_type_set",
      entityId: "e-new",
      actor: ACTOR,
      data: { projectId: "p1", chartString: "cs-1", termId: TERM, projectType: "DALI PATEO" },
    });
  });

  it("updateProjectType sets the type on an existing entry, or clears it", async () => {
    (prisma.budgetEntry.findFirst as any).mockResolvedValue({ id: "e1" });
    await updateProjectType({ projectId: "p1", chartString: "cs-1", termId: TERM }, null, BY);
    expect(prisma.budgetEntry.update).toHaveBeenCalledWith({ where: { id: "e1" }, data: { projectType: null } });
    expect(emit).toHaveBeenCalledWith(prisma, expect.objectContaining({ entityId: "e1", data: expect.objectContaining({ projectType: null }) }));
  });

  it("upsertNote deletes the note when the text is blank", async () => {
    (prisma.budgetNote.findFirst as any).mockResolvedValue({ id: "n1" });
    await upsertNote({ projectId: null, chartString: "cs-core", termId: TERM }, "   ", BY);
    expect(prisma.budgetNote.delete).toHaveBeenCalledWith({ where: { id: "n1" } });
    expect(prisma.budgetNote.create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "budget.note.set",
      entityId: "n1",
      actor: ACTOR,
      data: { projectId: null, chartString: "cs-core", termId: TERM, cleared: true },
    });
  });

  it("upsertNote does nothing and emits nothing when clearing a note that does not exist", async () => {
    (prisma.budgetNote.findFirst as any).mockResolvedValue(null);
    await upsertNote({ projectId: null, chartString: "cs-core", termId: TERM }, "", BY);
    expect(prisma.budgetNote.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("upsertNote creates or updates a note without putting its text in the event", async () => {
    (prisma.budgetNote.findFirst as any).mockResolvedValue(null);
    (prisma.budgetNote.create as any).mockResolvedValue({ id: "n2" });
    await upsertNote({ projectId: "p1", chartString: "cs", termId: TERM }, "confidential reasoning", BY);
    (prisma.budgetNote.findFirst as any).mockResolvedValue({ id: "n2" });
    await upsertNote({ projectId: "p1", chartString: "cs", termId: TERM }, "more", BY);
    expect(prisma.budgetNote.update).toHaveBeenCalledWith({ where: { id: "n2" }, data: { note: "more" } });
    const calls = vi.mocked(emit).mock.calls.map((c) => c[1]);
    expect(calls.map((c) => [c.type, c.entityId])).toEqual([["budget.note.set", "n2"], ["budget.note.set", "n2"]]);
    expect(JSON.stringify(calls)).not.toContain("confidential reasoning");
  });

  it("updateChartString guards against a colliding target chart string", async () => {
    (prisma.budgetEntry.findFirst as any)
      .mockResolvedValueOnce({ id: "e1" }) // the source row
      .mockResolvedValueOnce({ id: "e2" }); // a different row already at the target
    await expect(
      updateChartString({ projectId: "p1", chartString: "cs-old", termId: TERM }, "cs-new", BY),
    ).rejects.toThrow(/already exists/i);
    expect(emit).not.toHaveBeenCalled();
  });

  it("updateChartString moves the entry (and its note) inside a transaction", async () => {
    (prisma.budgetEntry.findFirst as any)
      .mockResolvedValueOnce({ id: "e1" }) // source
      .mockResolvedValueOnce(null); // no collision at target
    const txEntry = { update: vi.fn() };
    const txNote = { findFirst: vi.fn().mockResolvedValue({ id: "n1" }), update: vi.fn() };
    const tx = { budgetEntry: txEntry, budgetNote: txNote };
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(tx));

    await updateChartString({ projectId: "p1", chartString: "cs-old", termId: TERM }, "cs-new", BY);

    expect(txEntry.update).toHaveBeenCalledWith({
      where: { id: "e1" },
      data: { chartString: "cs-new" },
    });
    expect(txNote.update).toHaveBeenCalledWith({
      where: { id: "n1" },
      data: { chartString: "cs-new" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "budget.entry.chart_string_changed",
      entityId: "e1",
      actor: ACTOR,
      data: { projectId: "p1", termId: TERM, from: "cs-old", to: "cs-new" },
    });
  });
});

describe("getBudgetData — purchases", () => {
  const sums = (rows: Array<{ projectId: string | null; chartString: string | null; total: number }>) => {
    (prisma as any).expense = {
      groupBy: vi.fn().mockResolvedValue(rows.map((r) => ({ projectId: r.projectId, chartString: r.chartString, _sum: { total: r.total } }))),
    };
    return (prisma as any).expense.groupBy as ReturnType<typeof vi.fn>;
  };

  it("does not query purchases unless asked, and reports zero", async () => {
    const groupBy = sums([{ projectId: "p1", chartString: "cs-1", total: 99 }]);
    setup({ projects: [{ id: "p1", name: "Alpha" }], entries: [{ id: "e1", projectId: "p1", chartString: "cs-1", termId: TERM, revenue: 100, projectType: null }] });
    const data = await getBudgetData(TERM);
    expect(groupBy).not.toHaveBeenCalled();
    expect(data.groups[0].rows[0].purchases).toBe(0);
    expect(data.grandTotalPurchases).toBe(0);
    expect(data.grandTotalNet).toBe(100);
  });

  it("sums approved and paid expenses for the term, separate from payroll expense", async () => {
    const groupBy = sums([{ projectId: "p1", chartString: "cs-1", total: 40.5 }]);
    setup({
      projects: [{ id: "p1", name: "Alpha" }],
      entries: [{ id: "e1", projectId: "p1", chartString: "cs-1", termId: TERM, revenue: 500, projectType: null }],
      expenses: [{ projectId: "p1", chartString: "cs-1", earnings: 200 }],
    });
    const data = await getBudgetData(TERM, { purchases: true });
    expect(groupBy.mock.calls[0][0].where).toEqual({ termId: TERM, status: { in: ["APPROVED", "PAID"] }, chartString: { not: null } });
    const row = data.groups[0].rows[0];
    expect(row.expense).toBe(200);
    expect(row.purchases).toBe(40.5);
    expect(row.net).toBe(259.5);
    expect(data.groups[0].totalPurchases).toBe(40.5);
    expect(data.grandTotalPurchases).toBe(40.5);
    expect(data.grandTotalNet).toBe(259.5);
  });

  it("creates a purchases-only row, and puts projectless purchases in the non-project bucket", async () => {
    sums([
      { projectId: null, chartString: "cs-social", total: 80 },
      { projectId: "p1", chartString: "cs-new", total: 20 },
      { projectId: "p1", chartString: null, total: 5 },
    ]);
    setup({ projects: [{ id: "p1", name: "Alpha" }] });
    const data = await getBudgetData(TERM, { purchases: true });
    const bucket = data.groups.find((g) => g.projectId === null)!;
    expect(bucket.rows).toEqual([expect.objectContaining({ chartString: "cs-social", purchases: 80, expense: 0, net: -80 })]);
    const alpha = data.groups.find((g) => g.projectId === "p1")!;
    expect(alpha.rows).toHaveLength(1);
    expect(alpha.rows[0]).toMatchObject({ chartString: "cs-new", purchases: 20, entryId: null });
    expect(data.grandTotalPurchases).toBe(100);
    expect(data.grandTotalNet).toBe(-100);
  });
});
