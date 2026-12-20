import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { activeDomainLeadWhere, getCoreAccessTermIds, isCoreCycle } from "~/lib/roles";
import { adminRecipientIds } from "~/lib/promotion-notify.server";
import { fullName } from "~/lib/display";
import {
  domainApplicationStatusInclude,
  inferDomainApplicationStatus,
} from "./domain-application-status";
import type { FeedbackRequestRow } from "./feedback-requests";


export type RequestFeedbackResult =
  | { ok: true; requestedAt: string }
  | { ok: false; status: 404 | 409; error: string };

export function domainLeadFeedbackLink(cycleId: string, domainId: string): string {
  return `/hiring/domain-lead?cycle=${cycleId}&domain=${domainId}#feedback-requests`;
}

export function cycleLeadFeedbackLink(cycleId: string): string {
  return `/hiring/lead/cycle/${cycleId}?tab=decisions#feedback-requests`;
}

function applicantEmail(user: { dartmouthEmail: string | null; netId: string | null }): string | null {
  return user.dartmouthEmail ?? (user.netId ? `${user.netId}@dartmouth.edu` : null);
}

export async function feedbackRecipients(
  cycleId: string,
  domainId: string,
): Promise<{ domainLeadIds: string[]; cycleLeadIds: string[] }> {
  const coreCycle = await isCoreCycle(cycleId);
  const [leadRows, adminIds, coreRows] = await Promise.all([
    coreCycle
      ? Promise.resolve([] as { userId: string }[])
      : prisma.domainLeadAssignment.findMany({
          where: { domainId, ...(await activeDomainLeadWhere()) },
          select: { userId: true },
        }),
    adminRecipientIds(),
    coreCycle
      ? Promise.resolve([] as { userId: string }[])
      : prisma.coreAssignment.findMany({
          where: { termId: { in: await getCoreAccessTermIds() } },
          select: { userId: true },
        }),
  ]);
  const domainLeadIds = [...new Set(leadRows.map((r) => r.userId))];
  const cycleLeadIds = [...new Set([...adminIds, ...coreRows.map((r) => r.userId)])].filter(
    (id) => !domainLeadIds.includes(id),
  );
  return { domainLeadIds, cycleLeadIds };
}

export async function requestFeedback(userId: string, domainApplicationId: string): Promise<RequestFeedbackResult> {
  const da = await prisma.domainApplication.findFirst({
    where: { id: domainApplicationId, selected: true, application: { userId } },
    include: {
      ...domainApplicationStatusInclude,
      domain: { select: { id: true, name: true } },
      application: {
        include: {
          statusUpdates: true,
          user: { select: { firstName: true, lastName: true } },
        },
      },
      feedbackRequest: { select: { id: true } },
    },
  });
  if (!da) return { ok: false, status: 404, error: "Application not found" };
  if (inferDomainApplicationStatus(da, "UnderReview") !== "Rejected") {
    return { ok: false, status: 409, error: "Feedback can only be requested on a role you weren't accepted to" };
  }
  if (da.feedbackRequest) return { ok: false, status: 409, error: "You've already requested feedback for this role" };

  let created: { requestedAt: Date };
  try {
    created = await prisma.hiringFeedbackRequest.create({
      data: { domainApplicationId },
      select: { requestedAt: true },
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") {
      return { ok: false, status: 409, error: "You've already requested feedback for this role" };
    }
    throw err;
  }

  const cycleId = da.application.applicationCycleId;
  const { domainLeadIds, cycleLeadIds } = await feedbackRecipients(cycleId, da.domainId);
  const recipients = [
    ...domainLeadIds.map((id) => ({ userId: id, link: domainLeadFeedbackLink(cycleId, da.domainId) })),
    ...cycleLeadIds.map((id) => ({ userId: id, link: cycleLeadFeedbackLink(cycleId) })),
  ].filter((r) => r.userId !== userId);
  if (recipients.length > 0) {
    await notify({
      eventType: "hiring.feedback_requested",
      createdByUserId: userId,
      message: {
        vars: {
          personName: fullName(da.application.user) || "An applicant",
          itemTitle: da.domain.name,
        },
        link: cycleLeadFeedbackLink(cycleId),
      },
      recipients,
    }).catch((err) => console.error("[feedback-request] notify failed:", err));
  }

  return { ok: true, requestedAt: created.requestedAt.toISOString() };
}

export async function listFeedbackRequests(cycleId: string, domainId?: string | null): Promise<FeedbackRequestRow[]> {
  const rows = await prisma.hiringFeedbackRequest.findMany({
    where: {
      domainApplication: {
        application: { applicationCycleId: cycleId },
        ...(domainId ? { domainId } : {}),
      },
    },
    orderBy: { requestedAt: "desc" },
    select: {
      id: true,
      domainApplicationId: true,
      requestedAt: true,
      answeredAt: true,
      answeredBy: { select: { firstName: true, lastName: true } },
      domainApplication: {
        select: {
          domainId: true,
          domain: { select: { name: true } },
          application: {
            select: { user: { select: { firstName: true, lastName: true, dartmouthEmail: true, netId: true } } },
          },
        },
      },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    domainApplicationId: r.domainApplicationId,
    applicantName: fullName(r.domainApplication.application.user) || "Applicant",
    applicantEmail: applicantEmail(r.domainApplication.application.user),
    domainId: r.domainApplication.domainId,
    domainName: r.domainApplication.domain.name,
    requestedAt: r.requestedAt.toISOString(),
    answeredAt: r.answeredAt?.toISOString() ?? null,
    answeredByName: r.answeredBy ? fullName(r.answeredBy) || null : null,
  }));
}

export async function findFeedbackRequestScope(id: string) {
  const row = await prisma.hiringFeedbackRequest.findUnique({
    where: { id },
    select: {
      answeredAt: true,
      domainApplication: { select: { domainId: true, application: { select: { applicationCycleId: true } } } },
    },
  });
  if (!row) return null;
  return {
    answeredAt: row.answeredAt,
    cycleId: row.domainApplication.application.applicationCycleId,
    domainId: row.domainApplication.domainId,
  };
}

export async function markFeedbackAnswered(id: string, actorId: string) {
  return prisma.hiringFeedbackRequest.update({
    where: { id },
    data: { answeredAt: new Date(), answeredById: actorId },
    select: { answeredAt: true, answeredBy: { select: { firstName: true, lastName: true } } },
  });
}
