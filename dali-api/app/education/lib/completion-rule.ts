import { issuesCertificates, type OfferingType } from "./offering-type";

export type CompletionMode = "percent" | "sessions";

export type CompletionRuleUpdate = {
  completionThreshold?: number;
  completionMinSessions?: number | null;
};

export function parseCompletionRule(formData: FormData): CompletionRuleUpdate {
  const amount = Number(formData.get("completionAmount"));
  if (!Number.isFinite(amount) || amount <= 0) return {};
  if (formData.get("completionMode") === "sessions") {
    return { completionMinSessions: Math.max(1, Math.round(amount)) };
  }
  return {
    completionThreshold: Math.min(100, Math.max(1, amount)) / 100,
    completionMinSessions: null,
  };
}

/** "80% attendance", "5 sessions attended", or null when the course gives no certificate. */
export function certificateRule(o: {
  type: OfferingType;
  completionThreshold: number;
  completionMinSessions: number | null;
}): string | null {
  if (!issuesCertificates(o.type)) return null;
  if (!o.completionMinSessions) return `${Math.round(o.completionThreshold * 100)}% attendance`;
  return `${o.completionMinSessions} ${o.completionMinSessions === 1 ? "session" : "sessions"} attended`;
}

/** How many sessions someone must attend for a certificate, or null when the course gives none. */
export function sessionsForCertificate(
  o: { type: OfferingType; completionThreshold: number; completionMinSessions: number | null },
  totalSessions: number,
): number | null {
  if (!issuesCertificates(o.type)) return null;
  return o.completionMinSessions ?? Math.ceil(Number((o.completionThreshold * totalSessions).toFixed(6)));
}

/** Whether a student who still needs `needed - attended` sessions is short on time: `spent` can't miss another, `out` can't get there. */
export function certificateRisk(needed: number | null, attended: number, left: number, held: number): "spent" | "out" | null {
  const more = needed === null ? 0 : needed - attended;
  if (more <= 0 || held === 0) return null;
  if (more > left) return "out";
  return more === left && attended < held ? "spent" : null;
}
