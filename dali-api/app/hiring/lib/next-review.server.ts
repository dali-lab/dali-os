import { prisma } from "~/lib/db.server";
import { applicationBlindLabel } from "./anonymization.server";
import { inReviewDomainApplicationFilter } from "./application-pipeline-filter";
import { inReviewWhere } from "./application-pipeline.server";

export type NextReview = { left: number; next: { applicationId: string; name: string } | null };

/** The reviews someone still owes in a cycle, and the one after the application they are on. */
export async function loadNextReview(args: {
  userId: string;
  cycleId: string;
  applicationId: string;
  domainIds: string[];
}): Promise<NextReview> {
  const { userId, cycleId, applicationId, domainIds } = args;
  const reviews = await prisma.applicationReview.findMany({
    where: {
      cycleReviewer: { userId, applicationCycleId: cycleId },
      domainApplication: {
        selected: true,
        ...inReviewDomainApplicationFilter,
        application: await inReviewWhere({ applicationCycleId: cycleId }),
      },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      submittedAt: true,
      domainApplication: {
        select: {
          application: { select: { id: true, user: { select: { firstName: true, lastName: true } } } },
        },
      },
    },
  });
  const here = reviews.findIndex((r) => r.domainApplication.application.id === applicationId);
  const waiting = [...reviews.slice(here + 1), ...reviews.slice(0, Math.max(here, 0))].filter(
    (r) => !r.submittedAt && r.domainApplication.application.id !== applicationId,
  );
  const upNext = waiting[0]?.domainApplication.application;
  if (!upNext) return { left: 0, next: null };
  const label = await applicationBlindLabel({ cycleId, applicationId: upNext.id, domainIds });
  return {
    left: waiting.length,
    next: {
      applicationId: upNext.id,
      name: label ?? ([upNext.user.firstName, upNext.user.lastName].filter(Boolean).join(" ") || "Applicant"),
    },
  };
}
