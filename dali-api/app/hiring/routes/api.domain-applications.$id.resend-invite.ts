import type { Route } from "./+types/api.domain-applications.$id.resend-invite";
import { renderSlotMail } from "~/hiring/lib/slot-mail.server";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { notificationSlot } from "~/hiring/lib/email-variables";
import { logAuditEvent } from "~/lib/audit";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { getHiringEmail } from "~/hiring/lib/hiring-emails.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { applicantCancelledInterview } from "~/hiring/lib/domain-application-status";
import { isReopenedDraft, isWithdrawn } from "~/hiring/lib/application-pipeline-filter";
import { FIRST_INTERVIEW_ROUND_ID } from "~/hiring/lib/cycle-timeline";

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const domainApp = await prisma.domainApplication.findUnique({
    where: { id: params.id },
    include: {
      domain: { select: { id: true, name: true, displayName: true } },
      application: {
        include: {
          user: {
            select: {
              firstName: true,
              dartmouthEmail: true,
              netId: true,
            },
          },
          statusUpdates: { select: { newStatus: true, createdAt: true } },
        },
      },
      decisions: {
        where: { stage: "Released" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { type: true, interviewRoundId: true },
      },
      interviews: {
        where: { status: { in: ["Scheduled", "Completed", "CancelledByApplicant"] } },
        select: { status: true, interviewRoundId: true },
      },
    },
  });
  if (!domainApp) {
    return Response.json(
      { error: "Domain application not found" },
      { status: 404 },
    );
  }
  const denied = await requireCycleAccess(request, auth.user.sub, domainApp.application.applicationCycleId);
  if (denied) return denied;

  // Only meaningful when the applicant is currently sitting at "invited but
  // not booked". Latest released decision must be InvitedToInterview, and
  // there must be no Scheduled interview row already.
  if (domainApp.decisions[0]?.type !== "InvitedToInterview") {
    return Response.json(
      { error: "Applicant is not currently in the InvitedToInterview state." },
      { status: 409 },
    );
  }
  if (domainApp.interviews.some((i) => i.status === "Scheduled")) {
    return Response.json(
      { error: "An interview is already scheduled for this applicant." },
      { status: 409 },
    );
  }
  const roundId = domainApp.decisions[0].interviewRoundId ?? FIRST_INTERVIEW_ROUND_ID;
  if (
    isWithdrawn(domainApp.application.statusUpdates) ||
    applicantCancelledInterview(domainApp.interviews, roundId)
  ) {
    return Response.json(
      { error: "This applicant withdrew and can't book until a lead lets them rebook." },
      { status: 409 },
    );
  }

  if (isReopenedDraft(domainApp.application.statusUpdates)) {
    return Response.json(
      { error: "This applicant reopened their application and hasn't sent it again yet." },
      { status: 409 },
    );
  }

  const targetDomain = domainApp.domain ?? null;
  if (!targetDomain) {
    return Response.json(
      { error: "Domain application has no linked domain." },
      { status: 409 },
    );
  }

  const gate = await requireApiSignedOrForbidden(
    auth.user.sub,
    domainApp.application.applicationCycleId,
  );
  if (gate) return gate;

  const binding = await getHiringEmail(notificationSlot("InterviewInviteReminder"));
  if (!binding) {
    return Response.json(
      {
        error:
          "No email template is bound to InterviewInviteReminder in this cycle. Bind one on the Setup tab → Notification Emails.",
      },
      { status: 409 },
    );
  }

  const user = domainApp.application.user;
  const email =
    user?.dartmouthEmail ??
    (user?.netId ? `${user.netId}@dartmouth.edu` : null);
  if (!email || !user) {
    return Response.json(
      { error: "Applicant has no deliverable email address." },
      { status: 409 },
    );
  }

  const domainName = targetDomain.name ?? targetDomain.displayName ?? "";

  const { subject, html, text } = renderSlotMail(
    notificationSlot("InterviewInviteReminder"),
    binding,
    {
      firstName: user.firstName,
      domain: domainName,
    },
  );

  // Intentional resend — no dedupKey so it always delivers regardless of prior sends.
  let enqueueId: string | null = null;
  try {
    const { id } = await enqueueOutbound({
      channel: "email",
      purpose: "Hiring",
      dedupKey: null,
      target: email,
      recipientUserId: domainApp.application.userId,
      subject,
      bodyHtml: html,
      bodyText: text,
      eventType: "hiring.interview.invite",
    });
    enqueueId = id;
  } catch (err) {
    console.error("Failed to send invite reminder:", err);
    return Response.json(
      { error: "Couldn't send the email. Try again." },
      { status: 502 },
    );
  }
  await drainNow([enqueueId]);

  await logAuditEvent({
    action: "interview.invite-reminder.sent",
    userId: auth.user.sub,
    targetId: domainApp.id,
    metadata: {
      domainApplicationId: domainApp.id,
      applicationCycleId: domainApp.application.applicationCycleId,
      to: email,
    },
    request,
  });

  return Response.json({ ok: true });
}
