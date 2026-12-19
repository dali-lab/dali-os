import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: {
    projectChartString: { findMany: vi.fn(), update: vi.fn() },
    expenseCategory: { findMany: vi.fn(), update: vi.fn() },
    project: { findMany: vi.fn() },
  },
  notify: vi.fn(),
  adminRecipientIds: vi.fn(),
  currentTermStrict: vi.fn(),
  nextTerm: vi.fn(),
  isFeatureSwitchedOn: vi.fn(),
  checkChartStringLedger: vi.fn(),
  configured: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: m.prisma }));
vi.mock("~/lib/notify.server", () => ({ notify: m.notify }));
vi.mock("~/lib/promotion-notify.server", () => ({ adminRecipientIds: m.adminRecipientIds }));
vi.mock("~/lib/roles", () => ({ currentTermStrict: m.currentTermStrict, nextTerm: m.nextTerm }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureSwitchedOn: m.isFeatureSwitchedOn }));
vi.mock("~/lib/dartmouth-accounts.server", () => ({
  checkChartStringLedger: m.checkChartStringLedger,
  dartmouthAccountsConfigured: m.configured,
}));

import { changeDetail, runChartStringLedgerCheck } from "~/jobs/chart-string-ledger-check.server";
import type { LedgerCheck } from "~/lib/chart-string-ledger";

const NOW = new Date("2026-12-19T15:00:00Z");
const ctx = { now: NOW, lastSuccessAt: null, settings: { maxPerRun: 150 } };

const ok: LedgerCheck = { status: "ok", summary: null, warnings: [] };
const warn: LedgerCheck = {
  status: "warning",
  summary: null,
  warnings: [{ code: "ledger_payroll", message: "Dartmouth isn't accepting payroll on this grant. The award has ended." }],
};

const row = (over: Record<string, unknown> = {}) => ({
  id: "cs1",
  projectId: "p1",
  normalized: "523069.5000.B04626.XXXXX.330",
  ledgerStatus: "ok",
  term: { code: "27W" },
  project: { name: "Sample Project" },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.isFeatureSwitchedOn.mockResolvedValue(true);
  m.configured.mockReturnValue(true);
  m.adminRecipientIds.mockResolvedValue(["admin1"]);
  m.currentTermStrict.mockResolvedValue(null);
  m.nextTerm.mockResolvedValue({ id: "t27w", code: "27W", sortKey: 100, startDate: new Date("2027-03-01T00:00:00Z") });
  m.prisma.projectChartString.findMany.mockResolvedValue([]);
  m.prisma.expenseCategory.findMany.mockResolvedValue([]);
  m.prisma.project.findMany.mockResolvedValue([]);
  m.notify.mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
});

describe("changeDetail", () => {
  it("says nothing on a first check or when Dartmouth was unreachable either side", () => {
    expect(changeDetail(null, warn)).toBeNull();
    expect(changeDetail("unavailable", warn)).toBeNull();
    expect(changeDetail("ok", { status: "unavailable", summary: null, warnings: [] })).toBeNull();
    expect(changeDetail("warning", warn)).toBeNull();
  });

  it("describes each real change", () => {
    expect(changeDetail("ok", warn)).toBe("Dartmouth isn't accepting payroll on this grant. The award has ended.");
    expect(changeDetail("not_found", ok)).toBe("Dartmouth has the grant now, and it can take payroll.");
    expect(changeDetail("warning", ok)).toBe("Dartmouth's ledger shows no problems with it anymore.");
    expect(changeDetail("ok", { status: "not_found", summary: null, warnings: [] })).toBe(
      "Dartmouth no longer lists this grant.",
    );
  });
});

describe("runChartStringLedgerCheck", () => {
  it("does nothing while the flag is off", async () => {
    m.isFeatureSwitchedOn.mockResolvedValue(false);
    expect(await runChartStringLedgerCheck(ctx)).toEqual({ note: "The chart-string-ledger flag is off." });
    expect(m.checkChartStringLedger).not.toHaveBeenCalled();
  });

  it("fails loudly without an API key", async () => {
    m.configured.mockReturnValue(false);
    await expect(runChartStringLedgerCheck(ctx)).rejects.toThrow(/DARTMOUTH_API_KEY/);
  });

  it("checks this and next term's rows plus never-checked ones, and records the answer", async () => {
    m.currentTermStrict.mockResolvedValue({ id: "t26f" });
    m.prisma.projectChartString.findMany.mockResolvedValueOnce([row()]);
    m.checkChartStringLedger.mockResolvedValue(ok);
    const result = await runChartStringLedgerCheck(ctx);
    expect(m.prisma.projectChartString.findMany.mock.calls[0]![0].where).toEqual({
      isCurrent: true,
      OR: [{ termId: { in: ["t26f", "t27w"] } }, { ledgerCheckedAt: null }],
    });
    expect(m.prisma.projectChartString.update).toHaveBeenCalledWith({
      where: { id: "cs1" },
      data: { ledgerStatus: "ok", ledgerCheckedAt: NOW },
    });
    expect(m.notify).not.toHaveBeenCalled();
    expect(result).toMatchObject({ items: 1, failed: 0 });
  });

  it("notifies admins once per change, keyed so a rerun doesn't repeat it", async () => {
    m.prisma.projectChartString.findMany.mockResolvedValueOnce([row()]);
    m.checkChartStringLedger.mockResolvedValue(warn);
    await runChartStringLedgerCheck(ctx);
    expect(m.notify).toHaveBeenCalledExactlyOnceWith({
      eventType: "chart_string.ledger",
      message: {
        copyKey: "chart_string.ledger_changed",
        vars: {
          itemTitle: "Sample Project (27W)",
          itemDetail:
            "523069.5000.B04626.XXXXX.330. Dartmouth isn't accepting payroll on this grant. The award has ended.",
        },
        link: "/projects/p1",
        dedupKey: "chart-string-ledger:project:cs1:warning",
      },
      recipients: [{ userId: "admin1" }],
    });
  });

  it("checks expense categories too", async () => {
    m.prisma.expenseCategory.findMany.mockResolvedValue([
      { id: "k1", label: "Technigala", chartString: "20.330.161028.128512.3200", ledgerStatus: "warning" },
    ]);
    m.checkChartStringLedger.mockResolvedValue(ok);
    await runChartStringLedgerCheck(ctx);
    expect(m.prisma.expenseCategory.update).toHaveBeenCalledWith({
      where: { id: "k1" },
      data: { ledgerStatus: "ok", ledgerCheckedAt: NOW },
    });
    expect(m.notify.mock.calls[0]![0].message).toMatchObject({
      vars: { itemTitle: "Expense category Technigala" },
      link: "/expenses",
      dedupKey: "chart-string-ledger:category:k1:ok",
    });
  });

  it("counts Dartmouth not answering as a failure and keeps the stored status", async () => {
    m.prisma.projectChartString.findMany.mockResolvedValueOnce([row()]);
    m.checkChartStringLedger.mockResolvedValue({ status: "unavailable", summary: null, warnings: [] });
    const result = await runChartStringLedgerCheck(ctx);
    expect(m.prisma.projectChartString.update).not.toHaveBeenCalled();
    expect(result).toMatchObject({ items: 0, failed: 1 });
  });

  it("skips strings the check can't read", async () => {
    m.prisma.projectChartString.findMany.mockResolvedValueOnce([row({ normalized: "junk" })]);
    m.checkChartStringLedger.mockResolvedValue(null);
    expect(await runChartStringLedgerCheck(ctx)).toMatchObject({ items: 0, failed: 0 });
  });

  it("two weeks before a term, flags staffed sponsored projects with no string for it", async () => {
    m.nextTerm.mockResolvedValue({ id: "t27w", code: "27W", sortKey: 100, startDate: new Date("2027-01-02T00:00:00Z") });
    m.prisma.projectChartString.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { projectId: "p1", term: { code: "26F", sortKey: 99 }, project: { name: "Sample Project" } },
        { projectId: "p2", term: { code: "26F", sortKey: 99 }, project: { name: "Covered" } },
        { projectId: "p3", term: { code: "26F", sortKey: 99 }, project: { name: "Not staffed" } },
      ])
      .mockResolvedValueOnce([{ projectId: "p2" }]);
    m.prisma.project.findMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
    await runChartStringLedgerCheck(ctx);
    expect(m.notify).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message: expect.objectContaining({
          copyKey: "chart_string.missing_next_term",
          link: "/projects/p1",
          dedupKey: "chart-string-missing:p1:27W",
          vars: {
            itemTitle: "Sample Project (27W)",
            itemDetail: "Sample Project had its own chart string in 26F and has none for 27W, so payroll will charge the lab GL.",
          },
        }),
      }),
    );
  });

  it("doesn't look for missing strings when the next term is more than two weeks out", async () => {
    await runChartStringLedgerCheck(ctx);
    expect(m.prisma.projectChartString.findMany).toHaveBeenCalledTimes(1);
  });
});
