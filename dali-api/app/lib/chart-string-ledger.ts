import type { StatusMeaning } from "~/lib/status-meaning";
import type { ChartStringIssue } from "~/lib/chart-string";

export type LedgerStatus = "ok" | "warning" | "not_found" | "unavailable";

export type GrantStatus = "Active" | "Closing" | "On hold" | "At risk" | "Closed";

export type GrantRow = {
  pta: string;
  projectName: string;
  projectStatus: string;
  awardNumber: string;
  awardStatus: string;
  awardEnd: string | null;
  org: string;
  orgName: string | null;
  sponsor: string | null;
};

export type GlSummary = {
  kind: "GL";
  legal: boolean;
  description: string | null;
  dartmouthSays: string | null;
  reason: string | null;
  suggestion: string | null;
};

export type PtaeoSummary = {
  kind: "PTAEO";
  found: boolean;
  grant: GrantRow | null;
  payrollOk: boolean | null;
  payrollSays: string | null;
  suggestion: string | null;
};

export type LedgerSummary = GlSummary | PtaeoSummary;

export type LedgerCheck = {
  status: LedgerStatus;
  summary: LedgerSummary | null;
  warnings: ChartStringIssue[];
};

export const LAB_GL_PREFIX = "20.330.161028.128512.";

export function grantStatus(projectStatus: string, awardStatus: string): GrantStatus {
  if (projectStatus === "CLOSED" || awardStatus === "CLOSED") return "Closed";
  if (projectStatus === "PENDING_CLOSE") return "Closing";
  if (awardStatus === "ON_HOLD") return "On hold";
  if (awardStatus === "AT_RISK") return "At risk";
  return "Active";
}

export function grantTone(status: GrantStatus): StatusMeaning {
  if (status === "Active") return "done";
  if (status === "Closed") return "unset";
  return "waiting";
}

const DATE_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "America/New_York",
});

export function formatAwardEnd(iso: string | null, now: Date = new Date()): string | null {
  if (!iso) return null;
  const end = new Date(iso);
  if (Number.isNaN(end.getTime())) return null;
  return `${end.getTime() < now.getTime() ? "Ended" : "Ends"} ${DATE_FMT.format(end)}`;
}

export function hasEnded(iso: string | null, now: Date = new Date()): boolean {
  if (!iso) return false;
  const end = new Date(iso);
  return !Number.isNaN(end.getTime()) && end.getTime() < now.getTime();
}

export function cleanDartmouthMessage(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = raw
    .replace(/ORA-\d+:\s*/g, "")
    .replace(/\b[A-Z]+(?:_[A-Z]+)+\b,?\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  const sentence = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

export function glReason(segments: string[]): string | null {
  if (segments[0] === "18" && segments[1] === "722") {
    return "Old Magnuson Center line. DALI Lab charges entity 20, org 330 now.";
  }
  return null;
}

export function glSuggestion(segments: string[]): string | null {
  if (segments[0] === "18" && segments[1] === "722" && segments[3] === "128512" && segments[4]) {
    return `${LAB_GL_PREFIX}${segments[4]}`;
  }
  return null;
}

/** A PTAEO whose first two segments were fused, as a `tel:` autolink leaves
 *  them: `5226935000.B04560…` becomes the project.task.award to look up. */
export function fusedPtaCandidate(normalized: string): string | null {
  const m = /^(?:TEL:|MAILTO:|CALLTO:|SMS:)?(\d{6})(\d{4})\.([0-9A-Z]{6})(?:\.|$)/i.exec(normalized.trim());
  return m ? `${m[1]}.${m[2]}.${m[3].toUpperCase()}` : null;
}

export function ledgerWarnings(summary: LedgerSummary, now: Date = new Date()): ChartStringIssue[] {
  if (summary.kind === "GL") {
    if (summary.legal) return [];
    const why = summary.reason ?? summary.dartmouthSays ?? "Dartmouth didn't say why.";
    return [{ code: "ledger_gl_off", message: `Dartmouth's ledger has turned this line off. ${why}` }];
  }
  if (!summary.found || !summary.grant) {
    return [
      {
        code: "ledger_not_found",
        message: "This grant isn't in Dartmouth yet. New awards appear after OSP sets them up.",
      },
    ];
  }
  const out: ChartStringIssue[] = [];
  const status = grantStatus(summary.grant.projectStatus, summary.grant.awardStatus);
  if (status !== "Active") {
    out.push({ code: "ledger_grant_status", message: `Dartmouth shows this grant as ${status.toLowerCase()}.` });
  }
  if (summary.payrollOk === false) {
    out.push({
      code: "ledger_payroll",
      message: hasEnded(summary.grant.awardEnd, now)
        ? "Dartmouth isn't accepting payroll on this grant. The award has ended."
        : `Dartmouth isn't accepting payroll on this grant. ${summary.payrollSays ?? ""}`.trim(),
    });
  }
  return out;
}

export function ledgerStatusFor(summary: LedgerSummary, now: Date = new Date()): LedgerStatus {
  if (summary.kind === "PTAEO" && !summary.found) return "not_found";
  return ledgerWarnings(summary, now).length > 0 ? "warning" : "ok";
}

export function isLedgerSummary(value: unknown): value is LedgerSummary {
  if (!value || typeof value !== "object") return false;
  const kind = (value as { kind?: unknown }).kind;
  return kind === "GL" || kind === "PTAEO";
}

export const LEDGER_STATUSES: readonly LedgerStatus[] = ["ok", "warning", "not_found", "unavailable"];

export function isLedgerStatus(value: unknown): value is LedgerStatus {
  return typeof value === "string" && (LEDGER_STATUSES as readonly string[]).includes(value);
}
