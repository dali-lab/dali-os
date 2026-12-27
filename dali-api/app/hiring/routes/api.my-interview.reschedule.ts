import type { Route } from "./+types/api.my-interview.reschedule";
import { z } from "zod";
import { requireAuth } from "~/lib/auth";
import {
  NO_ACTIVE_INTERVIEW,
  TOO_LATE_TO_RESCHEDULE,
  TOO_SOON_TO_BOOK,
  rescheduleInterview,
} from "~/hiring/lib/interviews.server";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson, idSchema } from "~/lib/validate";
import { provisionInterviewMeet, deprovisionInterviewMeet } from "~/hiring/lib/interview-meet";
import { sendInterviewCancelEmails, sendInterviewInviteEmails } from "~/hiring/lib/interview-emails";
import {
  notifyInterviewAssigned,
  notifyInterviewCancelled,
} from "~/hiring/lib/interview-notifications";
import { BOOKING_FAILED, loadApplicantInterview } from "~/hiring/lib/applicant-interview.server";

const RescheduleSchema = z.object({
  newStart: z.string().datetime({ offset: true }),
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

  const body = await parseJson(request, RescheduleSchema);
  if (body instanceof Response) return withCors(request, body);
  const { newStart, domainApplicationId } = body;

  let rescheduled: Awaited<ReturnType<typeof rescheduleInterview>>;
  try {
    rescheduled = await rescheduleInterview({
      domainApplicationId,
      applicantUserId: auth.user.sub,
      newStart: new Date(newStart),
      request,
    });
  } catch (err: any) {
    if (err?.message === NO_ACTIVE_INTERVIEW) {
      return withCors(request, Response.json({ error: "No active interview found" }, { status: 404 }));
    }
    if (err?.message === TOO_LATE_TO_RESCHEDULE) {
      return withCors(request, Response.json({ error: "It's too late to reschedule. Email the DALI team for a new time." }, { status: 403 }));
    }
    if (err?.message === TOO_SOON_TO_BOOK) {
      return withCors(request, Response.json({ error: "That time is too soon. Pick a later time." }, { status: 409 }));
    }
    console.error("reschedule failed", err?.message);
    return withCors(request, Response.json({ error: BOOKING_FAILED }, { status: 409 }));
  }
  const { newInterview, oldInterviewId, oldCalendarEventId, oldInterviewers, oldInterviewerUserIds } = rescheduled;

  await deprovisionInterviewMeet({ id: oldInterviewId, calendarEventId: oldCalendarEventId });
  await provisionInterviewMeet(newInterview.id);

  sendInterviewCancelEmails(oldInterviewId, domainApplicationId, oldInterviewers).catch(() => {});
  sendInterviewInviteEmails(newInterview.id, domainApplicationId).catch(() => {});
  notifyInterviewCancelled({
    interviewId: oldInterviewId,
    interviewerUserIds: oldInterviewerUserIds,
    reason: "moved",
    createdByUserId: auth.user.sub,
  }).catch(() => {});
  notifyInterviewAssigned({
    assignmentIds: (newInterview.assignments ?? []).map((a) => a.id),
  }).catch(() => {});

  return withCors(request, Response.json(await loadApplicantInterview(newInterview.id), { status: 201 }));
}
