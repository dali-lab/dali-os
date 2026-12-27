import { prisma } from "~/lib/db.server";
import { applicationBlindLabel } from "./anonymization.server";
import { inReviewDomainApplicationFilter } from "./application-pipeline-filter";
import { inReviewWhere } from "./application-pipeline.server";

export type NextReview = {
  left: number;
  /** `domainName` is set for someone who reviews several domains, who can meet one applicant in each. */
  next: { applicationId: string; domainId: string; name: string; domainName: string | null } | null;
};

/** The reviews someone still owes in a cycle, and the one after the review they are on. */
export async function loadNextReview(args: {
  userId: string;
  cycleId: string;
  reviewId: string | null;
  domainIds: string[];
}): Promise<NextReview> {
  const { userId, cycleId, reviewId, domainIds } = args;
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
      id: true,
      submittedAt: true,
      domainApplication: {
        select: {
          domain: { select: { id: true, name: true, displayName: true } },
          application: { select: { id: true, user: { select: { firstName: true, lastName: true } } } },
        },
      },
    },
  });
  const here = reviews.findIndex((r) => r.id === reviewId);
  const applicationId = reviews[here]?.domainApplication.application.id;
  const waiting = [...reviews.slice(here + 1), ...reviews.slice(0, Math.max(here, 0))].filter(
    (r) => !r.submittedAt,
  );
  const next = waiting.find((r) => r.domainApplication.application.id === applicationId) ?? waiting[0];
  if (!next) return { left: 0, next: null };
  const { application: upNext, domain } = next.domainApplication;
  const label = await applicationBlindLabel({ cycleId, applicationId: upNext.id, domainIds });
  return {
    left: waiting.length,
    next: {
      applicationId: upNext.id,
      domainId: domain.id,
      domainName: domainIds.length > 1 ? (domain.displayName ?? domain.name) : null,
      name: label ?? ([upNext.user.firstName, upNext.user.lastName].filter(Boolean).join(" ") || "Applicant"),
    },
  };
}
