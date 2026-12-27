import { isInReviewPipeline, isReopenedDraft, isWithdrawn } from "./application-pipeline-filter";
import type { DecisionStage, DecisionType } from "~/types";

// Append-only Decision rows mean "current decision per type" is just the row at
// the highest stage reached for that type. Stage rank: Released > Final > Draft.
const STAGE_RANK: Record<DecisionStage, number> = {
  Draft: 0,
  Final: 1,
  Released: 2,
};

export type DecisionPill = {
  id?: string;
  type: DecisionType;
  stage: DecisionStage;
  waitlistRank: number | null;
  createdAt: Date;
};

type DecisionRow = {
  id?: string;
  type: DecisionType;
  stage: DecisionStage;
  waitlistRank?: number | null;
  interviewRoundId?: string | null;
  createdAt: Date | string;
};

// Each Interviews round's invite is its own decision: a released round-1
// invite doesn't settle the round-2 one.
function decisionKey(row: { type: DecisionType; interviewRoundId?: string | null }): string {
  return row.type === "InvitedToInterview" ? `${row.type}:${row.interviewRoundId ?? ""}` : row.type;
}

type SummarizeInput = {
  decisions: DecisionRow[];
};

// Returns one pill per DecisionType present on the DomainApplication, each at
// the highest stage that type has reached. Pills are ordered by the chosen
// row's createdAt (oldest first) so the timeline reads left-to-right.
export function summarizeDecisionPills(da: SummarizeInput): DecisionPill[] {
  const byType = new Map<DecisionType, DecisionRow>();
  for (const row of da.decisions) {
    const current = byType.get(row.type);
    if (!current) {
      byType.set(row.type, row);
      continue;
    }
    const rowRank = STAGE_RANK[row.stage];
    const currentRank = STAGE_RANK[current.stage];
    if (rowRank > currentRank) {
      byType.set(row.type, row);
    } else if (rowRank === currentRank) {
      // Tie on stage → keep the newer row.
      if (toDate(row.createdAt) > toDate(current.createdAt)) {
        byType.set(row.type, row);
      }
    }
  }

  return Array.from(byType.values())
    .map((row): DecisionPill => ({
      id: row.id,
      type: row.type,
      stage: row.stage,
      waitlistRank: row.waitlistRank ?? null,
      createdAt: toDate(row.createdAt),
    }))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

// The "current" decision is the single row with the highest stage rank across
// all types (ties broken by newest createdAt). Reject overrides Interview when
// both exist at the same stage, since Reject is the terminal outcome — but we
// don't need a special tie-break: the latest-stamped row wins. Callers use this
// id to draw the "current" emphasis on the decision pill row.
export function currentDecisionId(decisions: DecisionRow[]): string | null {
  if (decisions.length === 0) return null;
  let best: DecisionRow | null = null;
  for (const row of decisions) {
    if (!best) { best = row; continue; }
    const rowRank = STAGE_RANK[row.stage];
    const bestRank = STAGE_RANK[best.stage];
    if (rowRank > bestRank) { best = row; continue; }
    if (rowRank === bestRank && toDate(row.createdAt) > toDate(best.createdAt)) {
      best = row;
    }
  }
  return best?.id ?? null;
}

type LineageRow = {
  id?: string;
  type: DecisionType;
  stage: DecisionStage;
  interviewRoundId?: string | null;
  parentDecisionId: string | null;
  createdAt: Date | string;
};

export type DecisionStanding =
  | { state: "current" }
  | { state: "replaced" }
  | { state: "outcomeReleased"; outcome: "Accepted" | "Rejected" };

/** When this decision was last made: finalizing one doesn't make it newer, so a Final counts from its Draft. */
function madeAt(decisions: LineageRow[], key: string): number {
  return Math.max(
    ...decisions
      .filter((d) => decisionKey(d) === key && (d.stage === "Draft" || d.parentDecisionId === null))
      .map((d) => toDate(d.createdAt).getTime()),
  );
}

/** Whether a decision still stands among every decision on its domain application. Only the newest one made does, and none do once another outcome is released. */
export function decisionStanding(decision: LineageRow, decisions: LineageRow[]): DecisionStanding {
  const key = decisionKey(decision);
  const released = decisions.find(
    (d) => d.stage === "Released" && (d.type === "Accepted" || d.type === "Rejected") && decisionKey(d) !== key,
  );
  if (released) return { state: "outcomeReleased", outcome: released.type as "Accepted" | "Rejected" };
  const made = madeAt(decisions, key);
  const replaced = decisions.some((d) => decisionKey(d) !== key && madeAt(decisions, decisionKey(d)) > made);
  return { state: replaced ? "replaced" : "current" };
}

/** The Draft waiting to be finalized: the newest one that still stands and has no Final or Released row of its own. */
export function findFinalizableDraft<T extends LineageRow>(decisions: T[]): T | null {
  const open = decisions.filter(
    (d) =>
      d.stage === "Draft" &&
      !decisions.some((other) => decisionKey(other) === decisionKey(d) && other.stage !== "Draft") &&
      decisionStanding(d, decisions).state === "current",
  );
  return open.reduce<T | null>(
    (newest, d) => (!newest || toDate(d.createdAt) > toDate(newest.createdAt) ? d : newest),
    null,
  );
}

/** The rows still waiting on the hiring lead: for each domain application, the decision that still stands, at the highest stage it reached, unless it is out. */
export function pendingForHiringLead<T extends LineageRow & { domainApplicationId: string }>(rows: T[]): T[] {
  const byApplication = new Map<string, T[]>();
  for (const row of rows) byApplication.set(row.domainApplicationId, [...(byApplication.get(row.domainApplicationId) ?? []), row]);
  const best = new Map<string, T>();
  const keyOf = (row: T) => `${row.domainApplicationId}:${decisionKey(row)}`;
  for (const row of rows) {
    const key = keyOf(row);
    const current = best.get(key);
    if (!current) { best.set(key, row); continue; }
    const rowRank = STAGE_RANK[row.stage];
    const currentRank = STAGE_RANK[current.stage];
    if (rowRank > currentRank || (rowRank === currentRank && toDate(row.createdAt) > toDate(current.createdAt))) {
      best.set(key, row);
    }
  }
  return rows.filter(
    (row) =>
      best.get(keyOf(row)) === row &&
      row.stage !== "Released" &&
      decisionStanding(row, byApplication.get(row.domainApplicationId)!).state === "current",
  );
}

export type PrePipelinePill = "Reviewing" | "InterviewScheduled" | "PostInterview";

type PrePipelineInput = {
  closureReason?: string | null;
  application: { statusUpdates: Array<{ newStatus: string; createdAt?: Date | string }> };
  interviews: Array<{ status: string }>;
  decisions: unknown[];
};

// Pre-decision pill synthesized from interview/review state. Only meaningful
// when `summarizeDecisionPills` returns empty — callers are responsible for
// that gate.
export function synthesizePrePipelinePill(
  da: PrePipelineInput,
): PrePipelinePill | null {
  if (da.decisions.length > 0) return null;
  if (da.closureReason) return null;

  if (isWithdrawn(da.application.statusUpdates) || isReopenedDraft(da.application.statusUpdates)) return null;

  if (da.interviews.some((i) => i.status === "Scheduled")) {
    return "InterviewScheduled";
  }
  if (da.interviews.some((i) => i.status === "Completed")) {
    return "PostInterview";
  }

  if (isInReviewPipeline(da.application.statusUpdates)) return "Reviewing";

  return null;
}

function toDate(v: Date | string): Date {
  return v instanceof Date ? v : new Date(v);
}
