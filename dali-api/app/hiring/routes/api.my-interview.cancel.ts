import type { Route } from "./+types/api.my-interview.cancel";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { withEvents } from "~/lib/events/emit.server";
import { cancelInterview } from "~/hiring/lib/interviews.server";
import { withCors, handlePreflight } from "~/lib/cors";
import { idSchema, parseJson } from "~/lib/validate";
import { deprovisionInterviewMeet } from "~/hiring/lib/interview-meet";
import { getInterviewerRecipients, sendInterviewCancelEmails } from "~/hiring/lib/interview-emails";
import { getActiveInterviewerUserIds, notifyInterviewCancelled } from "~/hiring/lib/interview-notifications";
import { interviewChangeDeadlines } from "~/hiring/lib/interview-time";
import { loadApplicantInterview } from "~/hiring/lib/applicant-interview.server";

const CancelSchema = z.object({
  domainApplicationId: idSchema,
});

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const body = await parseJson(request, CancelSchema);
  if (body instanceof Response) return withCors(request, body);
  const { domainApplicationId } = body;

  const interview = await prisma.interview.findFirst({
    where: {
      domainApplicationId,
      domainApplication: { application: { userId: auth.user.sub } },
      status: "Scheduled",
    },
    include: { roomBooking: { select: { userId: true } } },
  });

  if (!interview) {
    return withCors(request, Response.json({ error: "No active interview found" }, { status: 404 }));
  }

  const config = await prisma.interviewConfig.findUnique({
    where: {
      applicationCycleId_interviewRoundId: {
        applicationCycleId: interview.applicationCycleId,
        interviewRoundId: interview.interviewRoundId,
      },
    },
  });
  if (new Date() >= interviewChangeDeadlines(interview.startTime, config).cancelBy) {
    return withCors(request, Response.json(
      { error: "Too late to cancel. Please contact the DALI team." },
      { status: 403 },
    ));
  }

  const { interviewers, interviewerUserIds } = await withEvents(async (tx) => {
    const interviewers = await getInterviewerRecipients(interview.id, tx);
    const interviewerUserIds = await getActiveInterviewerUserIds(interview.id, tx);
    await cancelInterview({ interview, by: "applicant", actorId: auth.user.sub, request }, tx);
    return { interviewers, interviewerUserIds };
  });

  await deprovisionInterviewMeet({ id: interview.id, calendarEventId: interview.calendarEventId });

  sendInterviewCancelEmails(interview.id, domainApplicationId, interviewers).catch(() => {});
  notifyInterviewCancelled({
    interviewId: interview.id,
    interviewerUserIds,
    reason: "applicant",
    createdByUserId: auth.user.sub,
  }).catch(() => {});

  return withCors(request, Response.json(await loadApplicantInterview(interview.id)));
}
