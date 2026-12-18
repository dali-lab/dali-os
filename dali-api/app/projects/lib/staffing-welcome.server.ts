import { prisma } from "~/lib/db.server";
import { staffingFinalizeWelcomeKey } from "~/lib/outbound-keys.server";

export type StaffingWelcomePost = {
  target: string;
  slackTs: string | null;
  sentAt: Date | null;
};

export async function findLatestStaffingWelcome(
  cycleId: string,
  projectId: string,
): Promise<StaffingWelcomePost | null> {
  const key = staffingFinalizeWelcomeKey(cycleId, projectId);
  return prisma.outboundMessage.findFirst({
    where: {
      channel: "slack_channel",
      status: "Sent",
      slackEditTs: null,
      OR: [{ dedupKey: key }, { dedupKey: { startsWith: `${key}:repost:` } }],
    },
    orderBy: { createdAt: "desc" },
    select: { target: true, slackTs: true, sentAt: true },
  });
}
