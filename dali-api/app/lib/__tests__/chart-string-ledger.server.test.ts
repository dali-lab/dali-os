import { beforeEach, describe, expect, it, vi } from "vitest";

const { isFeatureSwitchedOn, checkChartStringLedger } = vi.hoisted(() => ({
  isFeatureSwitchedOn: vi.fn(),
  checkChartStringLedger: vi.fn(),
}));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureSwitchedOn }));
vi.mock("~/lib/dartmouth-accounts.server", () => ({ checkChartStringLedger }));

import { ledgerColumns, ledgerForSave, toLedgerView } from "~/lib/chart-string-ledger.server";

const summary = { kind: "GL", legal: true, description: "x", dartmouthSays: null, reason: null, suggestion: null };

beforeEach(() => {
  vi.clearAllMocks();
  isFeatureSwitchedOn.mockResolvedValue(true);
});

describe("ledgerForSave", () => {
  it("skips the check while the flag is off", async () => {
    isFeatureSwitchedOn.mockResolvedValue(false);
    expect(await ledgerForSave("20.330.161028.128512.4000")).toBeNull();
    expect(isFeatureSwitchedOn).toHaveBeenCalledWith("chart-string-ledger", undefined);
    expect(checkChartStringLedger).not.toHaveBeenCalled();
  });

  it("never throws, so a save can't fail because of Dartmouth", async () => {
    checkChartStringLedger.mockRejectedValue(new Error("boom"));
    expect(await ledgerForSave("20.330.161028.128512.4000")).toBeNull();
    isFeatureSwitchedOn.mockRejectedValue(new Error("db"));
    expect(await ledgerForSave("20.330.161028.128512.4000")).toBeNull();
  });

  it("says the string wasn't checked when Dartmouth didn't answer", async () => {
    checkChartStringLedger.mockResolvedValue({ status: "unavailable", summary: null, warnings: [] });
    const check = await ledgerForSave("20.330.161028.128512.4000");
    expect(check?.warnings).toEqual([
      { code: "ledger_unavailable", message: "Dartmouth's ledger didn't answer, so this string wasn't checked." },
    ]);
  });

  it("passes a real answer through", async () => {
    const answer = { status: "ok", summary, warnings: [] };
    checkChartStringLedger.mockResolvedValue(answer);
    expect(await ledgerForSave("20.330.161028.128512.4000")).toEqual(answer);
  });
});

describe("ledgerColumns", () => {
  const now = new Date("2026-12-19T00:00:00Z");
  it("writes nothing when no check ran", () => {
    expect(ledgerColumns(null, now)).toEqual({});
  });
  it("writes status, time and summary", () => {
    expect(ledgerColumns({ status: "ok", summary: summary as never, warnings: [] }, now)).toEqual({
      ledgerStatus: "ok",
      ledgerCheckedAt: now,
      ledgerSummary: summary,
    });
  });
  it("keeps the last summary when Dartmouth didn't answer", () => {
    expect(ledgerColumns({ status: "unavailable", summary: null, warnings: [] }, now)).toEqual({
      ledgerStatus: "unavailable",
      ledgerCheckedAt: now,
    });
  });
});

describe("toLedgerView", () => {
  it("reads a stored check", () => {
    const at = new Date("2026-12-19T00:00:00Z");
    expect(toLedgerView({ ledgerStatus: "ok", ledgerCheckedAt: at, ledgerSummary: summary })).toEqual({
      status: "ok",
      checkedAt: at.toISOString(),
      summary,
    });
  });
  it("treats a cleared or unknown status as never checked", () => {
    expect(toLedgerView({ ledgerStatus: null, ledgerCheckedAt: null, ledgerSummary: summary })).toEqual({
      status: null,
      checkedAt: null,
      summary: null,
    });
    expect(toLedgerView({ ledgerStatus: "weird", ledgerCheckedAt: new Date(), ledgerSummary: {} }).status).toBeNull();
  });
});
