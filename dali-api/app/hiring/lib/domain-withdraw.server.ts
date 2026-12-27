import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { applicationState } from "~/hiring/lib/application-pipeline-filter";
import { getActiveCycleById } from "~/hiring/lib/cycles";
import { withdrawApplication } from "~/hiring/lib/application-status.server";

export type DomainWithdrawResult =
  | { ok: true; scope: "domain" | "application" }
  | { ok: false; status: 400 | 404 | 409; error: string };

export async function withdrawDomainApplication(args: {
  domainApplicationId: string;
  userId: string;
  request?: Request;
}): Promise<DomainWithdrawResult> {
  const da = await prisma.domainApplication.findUnique({
    where: { id: args.domainApplicationId },
    select: {
      id: true,
      selected: true,
      submittedAt: true,
      closureReason: true,
      decisions: { where: { stage: "Released" }, select: { id: true }, take: 1 },
      application: {
        select: {
          id: true,
          userId: true,
          applicationCycleId: true,
          statusUpdates: { select: { newStatus: true, createdAt: true } },
          domainApplications: {
            where: { selected: true, id: { not: args.domainApplicationId } },
            select: { closureReason: true },
          },
        },
      },
    },
  });
  if (!da || da.application.userId !== args.userId || !da.selected) {
    return { ok: false, status: 404, error: "We couldn't find that domain on your application." };
  }
  const state = applicationState(da.application.statusUpdates);
  if (state === "Withdrawn") {
    return { ok: false, status: 409, error: "Your application is already withdrawn." };
  }
  if (state !== "Submitted" || !da.submittedAt) {
    return { ok: false, status: 400, error: "You can only withdraw from a domain you've submitted." };
  }
  if (da.closureReason) {
    return { ok: false, status: 409, error: "This domain is already closed." };
  }
  if (da.decisions.length > 0) {
    return { ok: false, status: 409, error: "A decision has already been shared for this domain." };
  }
  if (!(await getActiveCycleById(da.application.applicationCycleId))) {
    return { ok: false, status: 400, error: "This cycle is closed. Contact the DALI team to withdraw." };
  }

  const othersWithdrawn = da.application.domainApplications.every(
    (other) => other.closureReason === "WithdrawnByApplicant",
  );
  if (othersWithdrawn) {
    await withdrawApplication({
      applicationId: da.application.id,
      cycleId: da.application.applicationCycleId,
      userId: args.userId,
      request: args.request,
    });
    return { ok: true, scope: "application" };
  }

  const closed = await prisma.domainApplication.updateMany({
    where: { id: da.id, closureReason: null },
    data: { closureReason: "WithdrawnByApplicant", closedAt: new Date() },
  });
  if (closed.count === 0) {
    return { ok: false, status: 409, error: "This domain is already closed." };
  }
  await logAuditEvent({
    action: "application.domain-withdraw",
    userId: args.userId,
    targetId: da.application.id,
    metadata: { cycleId: da.application.applicationCycleId, domainApplicationId: da.id },
    request: args.request,
  });
  return { ok: true, scope: "domain" };
}
