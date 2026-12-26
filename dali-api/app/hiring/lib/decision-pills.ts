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

// The Draft waiting to be finalized, if any: a Draft with no Final or Released
// sibling of the same type (and, for invites, the same Interviews round). Decision is append-only, so finalizing doesn't edit
// the Draft — it writes a Final row whose parent is the Draft — which is why
// "already finalized" is a question about siblings rather than about this row.
//
// One definition, shared by every surface that offers the action: the domain
// lead dashboard's Interviews and Reviews tables, and the Decisions card on an
// application's own page.
export function findFinalizableDraft<T extends DecisionRow & { interviewRoundId: string | null }>(
  decisions: T[],
): T | null {
  const open = decisions.filter(
    (d) =>
      d.stage === "Draft" &&
      !decisions.some(
        (other) =>
          decisionKey(other) === decisionKey(d) &&
          (other.stage === "Final" || other.stage === "Released"),
      ),
  );
  return open.reduce<T | null>(
    (newest, d) => (!newest || toDate(d.createdAt) > toDate(newest.createdAt) ? d : newest),
    null,
  );
}

// The rows still waiting on the hiring lead: per (domain application, type,
// and Interviews round for invites),
// the newest row at the highest stage reached, unless that stage is Released.
// Decision is append-only, so a finalized Draft and a released Final both keep
// their own stage; what marks them as handled is the later sibling. Reading
// siblings (rather than the parent link) also retires a Draft that delibs
// re-created after the Final was written, which the finalize route refuses
// with "already finalized".
export function pendingForHiringLead<
  T extends {
    domainApplicationId: string;
    type: DecisionType;
    stage: DecisionStage;
    interviewRoundId?: string | null;
    createdAt: Date | string;
  },
>(rows: T[]): T[] {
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
  return rows.filter((row) => best.get(keyOf(row)) === row && row.stage !== "Released");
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
