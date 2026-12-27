import { formatDateShort } from "~/lib/display";
import { prisma } from "~/lib/db.server";
import {
  inferDomainApplicationStatus,
  domainApplicationStatusInclude,
} from "./domain-application-status";
import type { ApplicationCycleStatus } from "~/generated/prisma/enums";
import type { DomainAppData } from "~/hiring/components/ApplicationTracker";
import { ensureInterviewMeetUrl } from "~/hiring/lib/interview-meet";
import { applicantDeadline, domainCloseDate, isDomainClosed } from "./domain-windows";
import { joinNames } from "./tracker-stage";
import { missingAnswersNote } from "./applicant-status";
import type { Question } from "~/types";
import { FIRST_INTERVIEW_ROUND_ID } from "./cycle-timeline";
import { interviewChangeDeadlines } from "./interview-time";

// The applicant's tracker for one cycle: their application's overall status
// and, per selected domain, its inferred stage and any scheduled interview.
// Shared by the student tracker (/portal/hiring) and the member portals.
export async function loadApplicationTracker(
  userId: string,
  cycleId: string,
  cycleStatus: ApplicationCycleStatus,
) {
  const [application, configs, cycle, readyDomainRows] = await Promise.all([
    prisma.application.findFirst({
      where: { userId, applicationCycleId: cycleId },
      include: {
        statusUpdates: true,
        applicationFormVersion: { select: { questions: true } },
        domainApplications: {
          where: { selected: true },
          include: {
            ...domainApplicationStatusInclude,
            domain: true,
            challengeFormVersion: { select: { questions: true } },
            continuedInterestFormVersion: { select: { questions: true } },
            feedbackRequest: { select: { requestedAt: true, answeredAt: true } },
          },
        },
      },
    }),
    prisma.interviewConfig.findMany({
      where: { applicationCycleId: cycleId },
      select: {
        interviewRoundId: true,
        slotDurationMinutes: true,
        rescheduleNoticeHours: true,
        cancelNoticeHours: true,
      },
    }),
    prisma.applicationCycle.findUnique({ where: { id: cycleId }, select: { closeDate: true, hasInterviews: true } }),
    prisma.domainApplicationCycle.findMany({
      where: { applicationCycleId: cycleId, isReady: true },
      select: { domainId: true, closeDate: true, domain: { select: { name: true } } },
    }),
  ]);
  const cycleWindow = cycle ?? { closeDate: null };

  // Use the most recent status update so Withdrawn (which always follows Submitted)
  // takes precedence over the earlier Submitted/Draft entries.
  const latestStatus = application?.statusUpdates
    .slice()
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]?.newStatus;
  const applicationStatus = latestStatus === "Withdrawn" || latestStatus === "Draft"
    ? latestStatus
    : application?.statusUpdates.some((u) => u.newStatus === "Submitted")
      ? "Submitted"
      : application
        ? "Draft"
        : null;

  // Per-ready-domain window: null when a domain isn't in the ready set at all
  // (e.g. a DA whose domain went unready after submission — treated as never
  // closing rather than hiding its card).
  const windowByDomainId = new Map(readyDomainRows.map((d) => [d.domainId, d]));
  const closeDateOf = (domainId: string): Date | null => {
    const w = windowByDomainId.get(domainId);
    return w ? domainCloseDate(w, cycleWindow) : null;
  };
  const isClosed = (domainId: string): boolean => {
    const w = windowByDomainId.get(domainId);
    return w ? isDomainClosed(w, cycleWindow) : false;
  };

  const selectedDomainIds = new Set(
    (application?.domainApplications ?? []).map((da: any) => da.domainId),
  );
  const changeableDomainIds = new Set(
    (application?.domainApplications ?? []).filter((da) => !da.closureReason).map((da) => da.domainId),
  );
  const deadline = applicantDeadline(readyDomainRows, cycleWindow, changeableDomainIds);

  const submitted = application?.statusUpdates
    .filter((u) => u.newStatus === "Submitted")
    .reduce<Date | null>((latest, u) => (latest && latest > u.createdAt ? latest : u.createdAt), null);
  const questionsOf = (version: { questions: unknown } | null | undefined) => (version?.questions ?? []) as Question[];
  const generalMissing = missingAnswersNote(
    questionsOf(application?.applicationFormVersion),
    (application?.answers ?? {}) as Record<string, string>,
  );
  const missingFor = (da: any): string | null =>
    (da.continuedFromId
      ? missingAnswersNote(questionsOf(da.continuedInterestFormVersion), da.continuedInterestAnswers ?? {})
      : missingAnswersNote(questionsOf(da.challengeFormVersion), da.answers ?? {})) ??
    (generalMissing && "General questions aren't finished");

  const domainApplications: DomainAppData[] = await Promise.all((application?.domainApplications ?? []).map(async (da: any) => {
    const inferredStatus = inferDomainApplicationStatus(
      { ...da, application: { statusUpdates: application!.statusUpdates } } as any,
      cycleStatus,
    );

    // Find active interview for this DA (filtered to Scheduled/Completed by the include)
    const activeInterview = da.interviews?.find(
      (i: any) => i.status === "Scheduled",
    );
    const released = da.decisions.filter((d: any) => d.stage === "Released");
    const invited = released.find((d: any) => d.type === "InvitedToInterview");
    const decision = released[0] && released[0].type !== "InvitedToInterview" ? released[0] : null;
    const completed = da.interviews?.find((i: any) => i.status === "Completed");
    const deadlines = activeInterview
      ? interviewChangeDeadlines(
          activeInterview.startTime,
          configs.find((c) => c.interviewRoundId === activeInterview.interviewRoundId),
        )
      : null;

    return {
      id: da.id,
      domainName: da.domain?.name ?? "Unknown",
      domainId: da.domainId,
      inferredStatus,
      withdrawnByApplicant: da.closureReason === "WithdrawnByApplicant",
      closed: isClosed(da.domainId),
      open: cycleStatus === "Open" && !isClosed(da.domainId),
      missing: da.submittedAt && applicationStatus !== "Draft" ? null : missingFor(da),
      hasInterviews: cycle?.hasInterviews ?? true,
      invitedAt: invited?.createdAt?.toISOString() ?? null,
      interviewedAt: completed?.startTime?.toISOString() ?? null,
      decidedAt: decision?.createdAt?.toISOString() ?? null,
      closeDate: closeDateOf(da.domainId)?.toISOString() ?? null,
      submittedAt: da.submittedAt ? da.submittedAt.toISOString() : null,
      feedbackRequest: da.feedbackRequest
        ? {
            requestedAt: da.feedbackRequest.requestedAt.toISOString(),
            answeredAt: da.feedbackRequest.answeredAt?.toISOString() ?? null,
          }
        : null,
      interview: activeInterview
        ? {
            id: activeInterview.id,
            startTime: activeInterview.startTime,
            endTime: activeInterview.endTime,
            status: activeInterview.status,
            rescheduleBy: deadlines!.rescheduleBy.toISOString(),
            cancelBy: deadlines!.cancelBy.toISOString(),
            room: activeInterview.room,
            zoomJoinUrl: activeInterview.zoomJoinUrl,
            videoUrl: await ensureInterviewMeetUrl(activeInterview),
          }
        : null,
    };
  }));

  // Slots are as long as the round the applicant is invited to.
  const invitedRound = (application?.domainApplications ?? [])
    .map((da: any) => da.decisions.find((d: any) => d.stage === "Released"))
    .find((d: any) => d?.type === "InvitedToInterview")?.interviewRoundId;
  const config =
    configs.find((c) => c.interviewRoundId === (invitedRound ?? FIRST_INTERVIEW_ROUND_ID)) ?? configs[0];

  const readyDomains = readyDomainRows.map((d) => ({
    id: d.domainId,
    name: d.domain.name,
    closed: isDomainClosed(d, cycleWindow),
    closeDate: domainCloseDate(d, cycleWindow)?.toISOString() ?? null,
  }));
  // Vacuously true with no ready domains at all — nothing left to apply to.
  const allDomainsClosed = readyDomains.every((d) => d.closed);

  return {
    hasApplication: !!application,
    applicationStatus,
    submittedAt: submitted?.toISOString() ?? null,
    domainApplications,
    slotDurationMinutes: config?.slotDurationMinutes ?? 30,
    deadline: deadline ? deadline.toISOString() : null,
    allDomainsClosed,
    openDomainsNote: describeOpenDomainsNote(readyDomains),
    hasOpenSelectedDomain: readyDomains.some((d) => !d.closed && changeableDomainIds.has(d.id)),
    addableDomainNames: readyDomains.filter((d) => !d.closed && !selectedDomainIds.has(d.id)).map((d) => d.name),
  };
}

/**
 * When some ready domains have closed and at least one is still open, the
 * line shown under the ApplicationOpen view: which domain(s) closed when, and
 * which are still taking applications. Null when there's nothing to report
 * (no mix of closed and open domains).
 */
export function describeOpenDomainsNote(
  domains: { name: string; closed: boolean; closeDate: string | null }[],
): string | null {
  const closed = domains.filter((d) => d.closed);
  const open = domains.filter((d) => !d.closed);
  if (closed.length === 0 || open.length === 0) return null;

  const byCloseDate = new Map<string, string[]>();
  for (const d of closed) {
    const key = d.closeDate ?? "";
    byCloseDate.set(key, [...(byCloseDate.get(key) ?? []), d.name]);
  }
  const closedSentences = [...byCloseDate.entries()].map(
    ([iso, names]) => `${joinNames(names)} closed ${iso ? formatMonD(iso) : "already"}`,
  );
  const openNames = joinNames(open.map((d) => d.name));
  const verb = open.length === 1 ? "is" : "are";
  return `${closedSentences.join(". ")}. ${openNames} ${verb} still open.`;
}

function formatMonD(iso: string): string {
  return formatDateShort(iso);
}
