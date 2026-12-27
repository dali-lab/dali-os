import type { Route } from "./+types/api.domain-applications.$id.schedule-interview";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { assignInterviewers } from "~/hiring/lib/scheduling";
import { provisionInterviewMeet } from "~/hiring/lib/interview-meet";
import { parseJson } from "~/lib/validate";
import { sendInterviewInviteEmails } from "~/hiring/lib/interview-emails";
import { notifyInterviewAssigned } from "~/hiring/lib/interview-notifications";
import { invitedRoundId } from "~/hiring/lib/interview-rounds.server";
import { isReopenedDraft, isWithdrawn } from "~/hiring/lib/application-pipeline-filter";
import { applicantCancelledInterview } from "~/hiring/lib/domain-application-status";
import {
  BOOKING_FAILED,
  modeForRound,
  loadApplicantInterview,
} from "~/hiring/lib/applicant-interview.server";

const ScheduleInterviewSchema = z.object({
  startTime: z.string().datetime({ offset: true }),
});

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const body = await parseJson(request, ScheduleInterviewSchema);
  if (body instanceof Response) return body;
  const { startTime } = body;

  const da = await prisma.domainApplication.findUnique({
    where: { id: params.id },
    include: {
      application: { include: { statusUpdates: { select: { newStatus: true, createdAt: true } } } },
      interviews: { where: { status: { in: ["Scheduled", "Completed", "CancelledByApplicant"] } } },
    },
  });

  if (!da) {
    return Response.json({ error: "Domain application not found" }, { status: 404 });
  }

  if (da.application.userId !== auth.user.sub) {
    return Response.json({ error: "Not your application" }, { status: 403 });
  }

  if (isWithdrawn(da.application.statusUpdates)) {
    return Response.json({ error: "You withdrew this application, so you can't book an interview." }, { status: 403 });
  }

  if (isReopenedDraft(da.application.statusUpdates)) {
    return Response.json({ error: "Submit your reopened application before you book an interview." }, { status: 403 });
  }

  const roundId = await invitedRoundId(da.id);
  if (!roundId) {
    return Response.json({ error: "Not invited to interview" }, { status: 403 });
  }

  if (applicantCancelledInterview(da.interviews, roundId)) {
    return Response.json(
      { error: "You cancelled your interview for this domain. Email the DALI team if you'd like to rebook." },
      { status: 403 },
    );
  }

  if (da.interviews.some((i) => i.status === "Scheduled" || (i.status === "Completed" && i.interviewRoundId === roundId))) {
    return Response.json({ error: "Interview already scheduled" }, { status: 409 });
  }

  if (!da.domainId) {
    return Response.json({ error: "Domain application is not attached to a domain" }, { status: 400 });
  }

  const config = await prisma.interviewConfig.findUnique({
    where: {
      applicationCycleId_interviewRoundId: {
        applicationCycleId: da.application.applicationCycleId,
        interviewRoundId: roundId,
      },
    },
    include: { rooms: { where: { archivedAt: null }, select: { id: true } } },
  });
  if (!config) {
    return Response.json({ error: "No interview config for this round" }, { status: 400 });
  }

  const slotStart = new Date(startTime);
  const slotEnd = new Date(slotStart.getTime() + config.slotDurationMinutes * 60_000);

  const earliestBookable = new Date(Date.now() + config.bookingNoticeHours * 60 * 60_000);
  if (slotStart < earliestBookable) {
    return Response.json(
      { error: `Interviews must be booked at least ${config.bookingNoticeHours} hours in advance` },
      { status: 409 },
    );
  }

  let interview: Awaited<ReturnType<typeof assignInterviewers>>;
  try {
    interview = await assignInterviewers(
      da.application.applicationCycleId,
      roundId,
      da.id,
      [da.domainId],
      slotStart,
      slotEnd,
      undefined,
      modeForRound(config.rooms.length),
      { userId: auth.user.sub, request },
    );
  } catch (err: any) {
    if (err?.code === "P2002") {
      return Response.json({ error: "Interview already scheduled" }, { status: 409 });
    }
    console.error("schedule-interview failed", err?.message);
    return Response.json({ error: BOOKING_FAILED }, { status: 409 });
  }

  await provisionInterviewMeet(interview.id);

  sendInterviewInviteEmails(interview.id, da.id).catch(() => {});
  notifyInterviewAssigned({
    assignmentIds: (interview.assignments ?? []).map((a) => a.id),
  }).catch(() => {});

  return Response.json(await loadApplicantInterview(interview.id), { status: 201 });
}
