import type {
  DomainApplicationGetPayload,
  DomainApplicationInclude,
} from "~/generated/prisma/models/DomainApplication";
import type { ApplicationCycleStatus } from "~/generated/prisma/enums";
import type { DomainApplicationStatus } from "~/types";
import { FIRST_INTERVIEW_ROUND_ID } from "./cycle-timeline";

// ─── Include fragment ─────────────────────────────────────────────────────────

/**
 * Prisma include fragment for a DomainApplication that loads all relations
 * required by `inferDomainApplicationStatus`. Spread this into any
 * `domainApplication.findUnique / findMany` call that needs to compute status.
 *
 * Example:
 *   const da = await prisma.domainApplication.findUniqueOrThrow({
 *     where: { id },
 *     include: domainApplicationStatusInclude,
 *   });
 *   const status = inferDomainApplicationStatus(da, cycleStatus);
 */
export const domainApplicationStatusInclude = {
  application: {
    include: {
      statusUpdates: true,
    },
  },
  // Ordered newest-first so the first Released entry we encounter is the latest.
  decisions: {
    orderBy: { createdAt: "desc" as const },
  },
  // A DomainApplication can accumulate historical Interview rows across
  // attempts. We include Scheduled, Completed, and CancelledByApplicant rows
  // so the status derivation can detect applicant withdrawals (cancelled
  // with nothing rebooked). CancelledByAdmin rows are admin-initiated and
  // don't count as withdrawal.
  interviews: {
    where: {
      status: { in: ["Scheduled", "Completed", "CancelledByApplicant"] as const },
    },
    orderBy: { createdAt: "desc" as const },
    include: { room: { select: { id: true, name: true } } },
  },
} satisfies DomainApplicationInclude;

// ─── Inferred input type ──────────────────────────────────────────────────────

type DomainApplicationWithStatusRelations = DomainApplicationGetPayload<{
  include: typeof domainApplicationStatusInclude;
}>;

type StatusInput = Pick<DomainApplicationWithStatusRelations, "closureReason" | "submittedAt"> & {
  application: { statusUpdates: { newStatus: string; createdAt?: Date }[] };
  decisions: Pick<DomainApplicationWithStatusRelations["decisions"][number], "stage" | "type" | "interviewRoundId">[];
  interviews: { status: string; interviewRoundId: string }[];
};

// ─── applicantCancelledInterview ─────────────────────────────────────────────

/** The applicant's own cancellation with nothing rebooked: a withdrawal from this round. */
export function applicantCancelledInterview(
  interviews: { status: string; interviewRoundId: string }[],
  roundId: string,
): boolean {
  const inRound = interviews.filter((i) => i.interviewRoundId === roundId);
  return (
    inRound.some((i) => i.status === "CancelledByApplicant") &&
    !inRound.some((i) => i.status === "Scheduled" || i.status === "Completed")
  );
}

// ─── inferDomainApplicationStatus ────────────────────────────────────────────

function latestAt(updates: { newStatus: string; createdAt?: Date }[], status: string): number | null {
  const times = updates.filter((u) => u.newStatus === status).map((u) => u.createdAt?.getTime() ?? 0);
  return times.length > 0 ? Math.max(...times) : null;
}

/**
 * Derives a `DomainApplicationStatus` from a domain application's loaded
 * relations. No database calls are made — all required data must already be
 * loaded (use `domainApplicationStatusInclude` to fetch it).
 *
 * `cycleStatus` is accepted for signature compatibility with existing callers
 * but is otherwise unused: ApplicationOpen now keys off this DA's own
 * `submittedAt` rather than the cycle's status, so a domain added after the
 * applicant's first submission (and therefore never itself submitted) reads
 * as ApplicationOpen even once the cycle has moved past Open.
 *
 * Decision tree (evaluated in order):
 *  1. Application is withdrawn and not reopened since         → Withdrawn
 *  1b. Reopened and not submitted again                       → ApplicationOpen
 *  2. closureReason == AcceptedElsewhere                      → AcceptedElsewhere
 *  2b. closureReason == WithdrawnByApplicant                  → Withdrawn
 *  3. This DA's submittedAt is null                           → ApplicationOpen
 *  4. submittedAt set AND no Released decision                → Pending
 *  5. Latest Released decision type == Rejected                → Rejected
 *  Steps 6-8b only look at interviews in the round the latest invite is for.
 *  6. Latest Released decision type == InvitedToInterview
 *     AND no interview record exists                          → InvitedToInterview
 *  7. Latest Released decision type == InvitedToInterview
 *     AND interview.status == Scheduled                       → InterviewScheduled
 *  8. interview.status == Completed
 *     AND latest Released decision == InvitedToInterview      → PostInterviewPending
 *  8b. No Scheduled/Completed interview but a
 *      CancelledByApplicant interview exists                  → Withdrawn
 *  9. Latest Released decision type == Accepted                → Accepted
 *  10. Latest Released decision type == Waitlisted              → Waitlisted
 */
export function inferDomainApplicationStatus(
  domainApplication: StatusInput,
  cycleStatus: ApplicationCycleStatus,
): DomainApplicationStatus {
  const { application, decisions, interviews } = domainApplication;

  const withdrawnAt = latestAt(application.statusUpdates, "Withdrawn");
  const reopenedAt = latestAt(application.statusUpdates, "Draft");
  const reopened = withdrawnAt !== null && reopenedAt !== null && reopenedAt > withdrawnAt;
  if (withdrawnAt !== null && !reopened) return "Withdrawn";
  if (reopened && (latestAt(application.statusUpdates, "Submitted") ?? 0) < reopenedAt) return "ApplicationOpen";

  // Step 2: this DA was administratively closed because the applicant was
  // accepted into another domain in the same cycle (single placement). Only
  // ever set on DAs with no Released decision, so it never overrides a real
  // outcome — it replaces what would otherwise be a stale "Pending".
  if (domainApplication.closureReason === "AcceptedElsewhere") {
    return "AcceptedElsewhere";
  }
  if (domainApplication.closureReason === "WithdrawnByApplicant") {
    return "Withdrawn";
  }

  // Step 3: this DA has never itself been submitted — whether because the
  // applicant hasn't submitted at all yet, or because the domain was added
  // (or reopened) after their last submission.
  if (!domainApplication.submittedAt) {
    return "ApplicationOpen";
  }

  // Decisions are ordered desc by createdAt, so the first Released entry is the latest.
  const latestReleased = decisions.find((d) => d.stage === "Released") ?? null;

  // Step 4: submitted but no Released decision yet
  if (!latestReleased) {
    return "Pending";
  }

  const decisionType = latestReleased.type;

  // Step 3
  if (decisionType === "Rejected") {
    return "Rejected";
  }

  if (decisionType === "InvitedToInterview") {
    // interviews[] is pre-filtered to Scheduled|Completed|CancelledByApplicant
    // rows by the include fragment.
    const round = latestReleased.interviewRoundId ?? FIRST_INTERVIEW_ROUND_ID;
    const inRound = interviews.filter((i) => i.interviewRoundId === round);
    const scheduled = inRound.find((i) => i.status === "Scheduled");
    const completed = inRound.find((i) => i.status === "Completed");

    if (scheduled) {
      // Step 5: a future interview is on the calendar
      return "InterviewScheduled";
    }
    if (completed) {
      // Step 6: interview happened, decision hasn't advanced
      return "PostInterviewPending";
    }
    if (applicantCancelledInterview(interviews, round)) {
      // Step 6b: applicant cancelled — treat as withdrawal
      return "Withdrawn";
    }
    // Step 4: invited but nothing booked yet
    return "InvitedToInterview";
  }

  // Step 7
  if (decisionType === "Accepted") {
    return "Accepted";
  }

  // Step 8
  if (decisionType === "Waitlisted") {
    return "Waitlisted";
  }

  // TypeScript exhaustiveness guard — all DecisionType values are handled above
  const _exhaustive: never = decisionType;
  throw new Error(`Unhandled decision type: ${_exhaustive}`);
}
