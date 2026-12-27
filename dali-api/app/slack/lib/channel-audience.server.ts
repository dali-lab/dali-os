import { prisma } from "~/lib/db.server";
import type { SlackInviteCandidate } from "~/slack/lib/slack-sync.server";

export const SLACK_INVITE_SELECT = {
  id: true,
  slackUserId: true,
  daliEmail: true,
  dartmouthEmail: true,
  personalEmail: true,
} as const;

export async function coreAndAdminCandidates(termId: string): Promise<SlackInviteCandidate[]> {
  const [core, admins] = await Promise.all([
    prisma.coreAssignment.findMany({
      where: { termId },
      select: { user: { select: SLACK_INVITE_SELECT } },
    }),
    prisma.adminMembership.findMany({ select: { user: { select: SLACK_INVITE_SELECT } } }),
  ]);
  return [...core, ...admins].map((r) => r.user);
}
