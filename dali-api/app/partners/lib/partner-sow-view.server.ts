import { prisma } from "~/lib/db.server";
import { getCollabToken } from "~/lib/collab-token.server";
import { getPresenceUser } from "~/lib/presence-user.server";
import { fullName } from "~/lib/display";
import { setSowState, sowApprovalStatus } from "~/partners/lib/partner-finance.server";
import type { SowApprovalInfo, SowState } from "~/partners/lib/partner-sow";

export const SOW_SHARED_NOTE = "Shared the statement of work with the partner.";

export async function loadSowApproval(applicationId: string): Promise<SowApprovalInfo> {
  const s = await sowApprovalStatus(applicationId);
  return {
    approvedAt: s.approvedAt ? s.approvedAt.toISOString() : null,
    approvedByName: s.approvedByName,
    editedSinceApproval: s.editedSinceApproval,
  };
}

export async function loadSowShared(applicationId: string): Promise<{ sharedAt: string; sharedByName: string | null } | null> {
  const row = await prisma.partnerActivity.findFirst({
    where: { applicationId, type: "Note", body: SOW_SHARED_NOTE },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, actorUserId: true },
  });
  if (!row) return null;
  const actor = row.actorUserId
    ? await prisma.user.findUnique({ where: { id: row.actorUserId }, select: { firstName: true, lastName: true } })
    : null;
  return { sharedAt: row.createdAt.toISOString(), sharedByName: (actor && fullName(actor)) || null };
}

/** Collab connection details the embedded SOW editor needs. */
export async function loadSowEditorSession(
  request: Request,
  user: { sub: string; firstName?: string | null; lastName?: string | null; email: string },
) {
  const fallbackName = fullName(user) || user.email;
  const presenceUser = await getPresenceUser(user.sub, fallbackName);
  return {
    collabToken: await getCollabToken(request),
    userName: presenceUser?.name ?? fallbackName,
    currentUserId: user.sub,
  };
}

/** The partner's approve action, shared by the application page and the full SOW page. */
export async function approveSowAsPartner(
  application: { id: string; sowState: SowState },
  actorUserId: string,
): Promise<{ ok: true } | { error: string }> {
  if (application.sowState !== "Shared" && application.sowState !== "Accepted") {
    return { error: "The statement of work is not ready for approval yet." };
  }
  return setSowState({ applicationId: application.id, to: "Accepted", actorUserId });
}
