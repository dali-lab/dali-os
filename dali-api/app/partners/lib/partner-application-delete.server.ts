import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEvents, type EventTx } from "~/lib/events/emit.server";

export type DeletePartnerApplicationResult =
  | { ok: true; id: string; title: string }
  | { ok: false; reason: "not-found" | "promoted"; message: string };

export async function removePartnerApplication(
  db: EventTx,
  applicationId: string,
  actorId: string,
  request?: Request,
): Promise<{ title: string } | null> {
  const existing = await db.partnerApplication.findUnique({
    where: { id: applicationId },
    select: { title: true, stage: true },
  });
  if (!existing) return null;
  await db.partnerApplication.delete({ where: { id: applicationId } });
  await emit(db, {
    type: "partner.application.deleted",
    entityId: applicationId,
    actor: memberActor(actorId),
    data: { stage: existing.stage },
    request,
    auditMetadata: { title: existing.title },
  });
  return { title: existing.title };
}

export async function deletePartnerApplication(
  applicationId: string,
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<DeletePartnerApplicationResult> {
  const existing = await prisma.partnerApplication.findUnique({
    where: { id: applicationId },
    select: { id: true, resultingProjectId: true },
  });
  if (!existing) {
    return { ok: false, reason: "not-found", message: "This application no longer exists." };
  }
  if (existing.resultingProjectId) {
    return { ok: false, reason: "promoted", message: "This application became a project, so it can't be deleted." };
  }
  const removed = await (tx
    ? removePartnerApplication(tx, applicationId, actorId, request)
    : withEvents((db) => removePartnerApplication(db, applicationId, actorId, request)));
  if (!removed) {
    return { ok: false, reason: "not-found", message: "This application no longer exists." };
  }
  return { ok: true, id: applicationId, title: removed.title };
}
