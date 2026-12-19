import { isFeatureSwitchedOn } from "~/lib/feature-flags.server";
import { checkChartStringLedger } from "~/lib/dartmouth-accounts.server";
import type { ChartStringIssue } from "~/lib/chart-string";
import type { Prisma } from "~/generated/prisma/client";
import { isLedgerStatus, isLedgerSummary, type LedgerCheck, type LedgerStatus, type LedgerSummary } from "~/lib/chart-string-ledger";

export const LEDGER_FLAG = "chart-string-ledger" as const;

const UNAVAILABLE_WARNING: ChartStringIssue = {
  code: "ledger_unavailable",
  message: "Dartmouth's ledger didn't answer, so this string wasn't checked.",
};

/** The ledger check a save runs. Null when the flag is off, no key is set, or
 *  anything goes wrong: a save never fails because of Dartmouth. */
export async function ledgerForSave(raw: string, request?: Request): Promise<LedgerCheck | null> {
  try {
    if (!(await isFeatureSwitchedOn(LEDGER_FLAG, request))) return null;
    const check = await checkChartStringLedger(raw);
    if (check?.status === "unavailable") return { ...check, warnings: [UNAVAILABLE_WARNING] };
    return check;
  } catch {
    return null;
  }
}

/** Columns to write for a check. An unavailable check keeps the last summary. */
export function ledgerColumns(check: LedgerCheck | null, now: Date = new Date()) {
  if (!check) return {};
  return {
    ledgerStatus: check.status,
    ledgerCheckedAt: now,
    ...(check.summary ? { ledgerSummary: check.summary as unknown as Prisma.InputJsonValue } : {}),
  };
}

export type LedgerView = {
  status: LedgerStatus | null;
  checkedAt: string | null;
  summary: LedgerSummary | null;
};

export function toLedgerView(row: {
  ledgerStatus: string | null;
  ledgerCheckedAt: Date | null;
  ledgerSummary: unknown;
}): LedgerView {
  const status = isLedgerStatus(row.ledgerStatus) ? row.ledgerStatus : null;
  return {
    status,
    checkedAt: status && row.ledgerCheckedAt ? row.ledgerCheckedAt.toISOString() : null,
    summary: status && isLedgerSummary(row.ledgerSummary) ? row.ledgerSummary : null,
  };
}
