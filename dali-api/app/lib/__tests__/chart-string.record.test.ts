import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    $transaction: vi.fn(),
    projectChartString: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
  },
}));
const { ledgerForSave } = vi.hoisted(() => ({ ledgerForSave: vi.fn() }));
vi.mock("~/lib/chart-string-ledger.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/chart-string-ledger.server")>()),
  ledgerForSave,
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { ChartStringValidationError, recordProjectChartString } from "~/lib/chart-string.server";

const db = prisma as unknown as {
  $transaction: ReturnType<typeof vi.fn>;
  projectChartString: Record<"findFirst" | "update" | "create", ReturnType<typeof vi.fn>>;
};

const input = { projectId: "p1", termId: "t26f", chartString: "521765.5000.B04373.XXXXX.330", createdById: "u1" };
const request = new Request("http://x");

beforeEach(() => {
  vi.clearAllMocks();
  ledgerForSave.mockResolvedValue(null);
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.projectChartString.findFirst.mockResolvedValue(null);
  db.projectChartString.create.mockResolvedValue({ id: "cs1", supersedesId: null });
});

describe("recordProjectChartString", () => {
  it("writes the row and emits project.chart_string.set with the audit detail kept out of data", async () => {
    await recordProjectChartString({ ...input, fundingType: "DALI_PTAEO", request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.chart_string.set",
      entityId: "p1",
      actor: { kind: "member", userId: "u1" },
      data: { termId: "t26f", type: expect.any(String), fundingType: "DALI_PTAEO", superseded: false },
      auditMetadata: { chartString: expect.any(String), supersededId: null, warnings: expect.any(Array) },
      request,
    });
  });

  it("deactivates the current row before inserting and flags the event as superseding", async () => {
    db.projectChartString.findFirst.mockResolvedValue({ id: "old" });
    db.projectChartString.create.mockResolvedValue({ id: "cs2", supersedesId: "old" });
    await recordProjectChartString(input);
    expect(db.projectChartString.update).toHaveBeenCalledWith({ where: { id: "old" }, data: { isCurrent: false } });
    expect(db.projectChartString.update.mock.invocationCallOrder[0]!).toBeLessThan(
      db.projectChartString.create.mock.invocationCallOrder[0]!,
    );
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      data: { superseded: true },
      auditMetadata: { supersededId: "old" },
    });
  });

  it("rejects an unparseable string without writing or emitting", async () => {
    await expect(recordProjectChartString({ ...input, chartString: "nope" })).rejects.toBeInstanceOf(
      ChartStringValidationError,
    );
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the insert throws", async () => {
    db.projectChartString.create.mockRejectedValueOnce(new Error("db down"));
    await expect(recordProjectChartString(input)).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("writes no ledger columns when the check didn't run", async () => {
    const result = await recordProjectChartString(input);
    const data = db.projectChartString.create.mock.calls[0]![0].data;
    expect(data).not.toHaveProperty("ledgerStatus");
    expect(result.ledger).toBeNull();
  });

  it("stores what Dartmouth said, fills the RAPPORT title and award end, and returns its warnings", async () => {
    const summary = {
      kind: "PTAEO",
      found: true,
      grant: {
        pta: "521765.5000.B04373",
        projectName: "Sample Grant",
        projectStatus: "CLOSED",
        awardNumber: "B04373",
        awardStatus: "CLOSED",
        awardEnd: "2026-09-01T04:00:00Z",
        org: "330",
        orgName: null,
        sponsor: null,
      },
      payrollOk: false,
      payrollSays: null,
      suggestion: null,
    };
    ledgerForSave.mockResolvedValue({
      status: "warning",
      summary,
      warnings: [{ code: "ledger_grant_status", message: "Dartmouth shows this grant as closed." }],
    });
    const result = await recordProjectChartString({ ...input, request });
    expect(ledgerForSave).toHaveBeenCalledWith(input.chartString, request);
    const data = db.projectChartString.create.mock.calls[0]![0].data;
    expect(data).toMatchObject({
      rapportName: "Sample Grant",
      awardEnd: new Date("2026-09-01T04:00:00Z"),
      ledgerStatus: "warning",
      ledgerSummary: summary,
    });
    expect(data.ledgerCheckedAt).toBeInstanceOf(Date);
    expect(result.warnings.map((w) => w.code)).toContain("ledger_grant_status");
    expect(result.ledger).toEqual({ status: "warning", summary });
    expect(vi.mocked(emit).mock.calls[0]![1].auditMetadata).toMatchObject({ ledgerStatus: "warning" });
  });

  it("keeps a RAPPORT title and award end someone typed", async () => {
    ledgerForSave.mockResolvedValue({
      status: "ok",
      summary: {
        kind: "PTAEO",
        found: true,
        grant: { projectName: "From Dartmouth", awardEnd: "2027-01-01T00:00:00Z" },
        payrollOk: true,
        payrollSays: null,
        suggestion: null,
      },
      warnings: [],
    });
    const awardEnd = new Date("2027-06-30T00:00:00Z");
    await recordProjectChartString({ ...input, rapportName: " Typed ", awardEnd });
    expect(db.projectChartString.create.mock.calls[0]![0].data).toMatchObject({ rapportName: "Typed", awardEnd });
  });
});
