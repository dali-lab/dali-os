import type { Route } from "./+types/api.cycles.$cycleId.interviews";
import { prisma } from "~/lib/db.server";
import { HIRING_STAFF_USER_SELECT } from "~/hiring/lib/user-shapes";
import { FIRST_INTERVIEW_ROUND_ID } from "~/hiring/lib/cycle-timeline";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { hasCycleAccess } from "~/lib/roles";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { seesAllCycleDomains } from "~/hiring/lib/cycle-access.server";
import { blindDomainApplicationRow } from "~/hiring/lib/anonymization.server";
import { applicationBlindLabelsForViewer } from "~/hiring/lib/blind-review.server";
import { availabilityByInterview } from "~/hiring/lib/scheduling";
import { inReviewWhere } from "~/hiring/lib/application-pipeline.server";
import { applicantCancelledInterview } from "~/hiring/lib/domain-application-status";

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  if (!(await hasCycleAccess(auth.user.sub, params.cycleId!)))
    return withCors(request, Response.json({ error: "Forbidden" }, { status: 403 }));

  const gate = await requireApiSignedOrForbidden(auth.user.sub, params.cycleId!);
  if (gate) return withCors(request, gate);

  // One Interviews round at a time: its interviews, and who it invited.
  const roundId = new URL(request.url).searchParams.get("round") ?? FIRST_INTERVIEW_ROUND_ID;
  const viewerId = auth.user.sub;
  const wholeCycle = await seesAllCycleDomains(viewerId, params.cycleId!, request);
  const reviewedDomain = { cycleReviewers: { some: { userId: viewerId, applicationCycleId: params.cycleId! } } };
  const [interviewRows, pendingRows] = await Promise.all([
    prisma.interview.findMany({
      where: {
        applicationCycleId: params.cycleId,
        interviewRoundId: roundId,
        ...(wholeCycle
          ? {}
          : {
              OR: [
                { domainApplication: { domain: reviewedDomain } },
                { assignments: { some: { cycleInterviewer: { userId: viewerId } } } },
              ],
            }),
      },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        status: true,
        zoomJoinUrl: true,
        videoUrl: true,
        room: { select: { id: true, name: true } },
        domainApplication: {
          select: {
            id: true,
            applicationId: true,
            domainId: true,
            domain: { select: { name: true } },
            application: { select: { user: { select: { id: true, firstName: true, lastName: true } } } },
          },
        },
        assignments: {
          select: {
            id: true,
            role: true,
            status: true,
            cycleInterviewer: {
              select: {
                userId: true,
                user: { select: HIRING_STAFF_USER_SELECT },
                domain: { select: { name: true } },
              },
            },
          },
        },
      },
      orderBy: { startTime: "asc" },
    }),
    // Pre-filter: DAs in this cycle with a Released invite to this round and
    // no Scheduled interview. We confirm in JS that the *latest* Released
    // decision is that invite (a follow-up Rejected/Waitlisted, or an invite
    // to a later round, overrides it) and that they haven't already
    // interviewed in this round. An applicant's own cancellation stays listed,
    // flagged as withdrawn, so a lead can let them rebook.
    prisma.domainApplication.findMany({
      where: {
        selected: true,
        application: await inReviewWhere({ applicationCycleId: params.cycleId }),
        decisions: {
          some: { type: "InvitedToInterview", stage: "Released", interviewRoundId: roundId },
        },
        interviews: { none: { status: "Scheduled" } },
        ...(wholeCycle ? {} : { domain: reviewedDomain }),
      },
      select: {
        id: true,
        applicationId: true,
        domain: { select: { name: true } },
        application: { select: { user: { select: { id: true, firstName: true, lastName: true } } } },
        decisions: {
          where: { stage: "Released" },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { id: true, type: true, interviewRoundId: true, createdAt: true },
        },
        interviews: {
          where: { status: { in: ["Completed", "CancelledByApplicant"] }, interviewRoundId: roundId },
          select: { status: true, interviewRoundId: true },
        },
      },
    }),
  ]);

  const blindLabels = await applicationBlindLabelsForViewer({
    viewerId: auth.user.sub,
    cycleId: params.cycleId!,
    rows: [...interviewRows.map((i) => i.domainApplication), ...pendingRows],
    request,
  });
  const shown = <T extends { applicationId: string; application: { user: { firstName: string; lastName: string } } }>(da: T) => {
    const label = blindLabels.get(da.applicationId);
    return label ? blindDomainApplicationRow(da, label) : da;
  };
  const interviews = interviewRows.map((i) => ({ ...i, domainApplication: shown(i.domainApplication) }));
  const pendingCandidates = pendingRows.map(shown);

  const pending = pendingCandidates
    .filter(
      (da) =>
        da.decisions[0]?.type === "InvitedToInterview" &&
        da.decisions[0].interviewRoundId === roundId &&
        !da.interviews.some((i) => i.status === "Completed"),
    )
    .map((da) => ({
      id: da.id,
      invitedAt: da.decisions[0]!.createdAt,
      withdrawn: applicantCancelledInterview(da.interviews, roundId),
      domainApplication: {
        id: da.id,
        domain: { name: da.domain.name },
        application: {
          user: {
            id: da.application.user.id,
            firstName: da.application.user.firstName,
            lastName: da.application.user.lastName,
          },
        },
      },
    }));

  const now = new Date();
  const reassignable = interviews.filter((i) => i.status === "Scheduled" && i.startTime > now);
  const availability = reassignable.length
    ? await availabilityByInterview(params.cycleId!, roundId, reassignable)
    : new Map();

  return withCors(
    request,
    Response.json({
      interviews: interviews.map((i) => ({ ...i, availability: availability.get(i.id) ?? {} })),
      pending,
    }),
  );
}
