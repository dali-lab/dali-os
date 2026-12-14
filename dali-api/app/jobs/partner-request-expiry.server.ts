import { prisma } from "~/lib/db.server";
import { emit, SYSTEM, withEvents } from "~/lib/events/emit.server";
import { logPartnerActivity } from "~/partners/lib/partner-activity.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

const CAP = 200;

function findExpiring(now: Date) {
  return prisma.partnerMeetingRequest.findMany({
    where: { status: "Pending", startTime: { lt: now } },
    select: { id: true, applicationId: true, contactId: true },
    take: CAP,
  });
}

export async function runPartnerRequestExpiry({ now }: JobContext): Promise<JobResult> {
  const expiring = await findExpiring(now);

  const failures = jobFailures("partner-request-expiry");
  let expired = 0;
  for (const request of expiring) {
    try {
      await expireRequest(request);
      expired += 1;
    } catch (err) {
      failures.record(`request ${request.id}`, err);
    }
  }

  const note = expiring.length === CAP ? `stopped at ${CAP} requests; the rest run next time` : undefined;
  return { items: expired, ...failures.result(), note };
}

type ExpiringRequest = Awaited<ReturnType<typeof findExpiring>>[number];

async function expireRequest(request: ExpiringRequest) {
  await withEvents(async (tx) => {
    await tx.partnerMeetingRequest.update({
      where: { id: request.id },
      data: { status: "Expired" },
    });
    await logPartnerActivity(tx, {
      applicationId: request.applicationId,
      contactId: request.contactId,
      type: "MeetingRequestDeclined",
      body: "Request expired",
      metadata: { requestId: request.id, expired: true },
    });
    await emit(tx, {
      type: "partner.meeting_request.expired",
      entityId: request.id,
      actor: SYSTEM,
      data: { applicationId: request.applicationId },
    });
  });
}
