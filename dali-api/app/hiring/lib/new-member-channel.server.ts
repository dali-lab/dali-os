import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { getNewMemberIdsForTerm } from "~/hiring/lib/new-member-cohort.server";
import { coreAndAdminCandidates, SLACK_INVITE_SELECT } from "~/slack/lib/channel-audience.server";
import { newMemberChannelName } from "~/slack/lib/channel-name";
import { slackSendAllowed } from "~/slack/lib/send-gate";
import {
  ensureChannel,
  inviteUsersToChannel,
  slackConfigured,
  slackErrorMessage,
  SLACK_NOT_CONFIGURED_MESSAGE,
} from "~/slack/lib/slack-client";
import { resolveSlackIdsForInvite } from "~/slack/lib/slack-sync.server";

type Result = { ok: true; message: string } | { ok: false; status: number; error: string };

export async function setUpNewMemberChannel(args: {
  termId: string;
  actorId: string;
  request: Request;
}): Promise<Result> {
  if (!slackSendAllowed()) {
    return { ok: false, status: 400, error: "Slack channels can only be created in production." };
  }
  if (!slackConfigured()) {
    return { ok: false, status: 400, error: SLACK_NOT_CONFIGURED_MESSAGE };
  }
  const term = await prisma.term.findUnique({
    where: { id: args.termId },
    select: { id: true, code: true },
  });
  if (!term) return { ok: false, status: 404, error: "Term not found." };

  const memberIds = await getNewMemberIdsForTerm(term.id);
  if (memberIds.length === 0) {
    return { ok: false, status: 400, error: `No new members start in ${term.code} yet.` };
  }

  try {
    const [people, coreAndAdmins] = await Promise.all([
      prisma.user.findMany({
        where: { id: { in: [...memberIds, args.actorId] } },
        select: SLACK_INVITE_SELECT,
      }),
      coreAndAdminCandidates(term.id),
    ]);
    const { slackIds, unresolvedUserIds } = await resolveSlackIdsForInvite([...people, ...coreAndAdmins]);
    const channel = await ensureChannel(newMemberChannelName(term.code));
    const { invited, skipped } = await inviteUsersToChannel(channel.id, slackIds);

    await logAuditEvent({
      action: "hiring.new_member_channel",
      userId: args.actorId,
      metadata: { termId: term.id, channel: channel.name, invited },
      request: args.request,
    });

    const notOnSlack = unresolvedUserIds.filter((id) => memberIds.includes(id)).length;
    const parts = [
      `${channel.created ? "Created" : "Found"} #${channel.name} and added ${invited} ${invited === 1 ? "person" : "people"}.`,
    ];
    if (skipped > 0) parts.push(`${skipped} already in it.`);
    if (notOnSlack > 0) {
      parts.push(`${notOnSlack} not on Slack yet. Run this again once they join.`);
    }
    return { ok: true, message: parts.join(" ") };
  } catch (err) {
    return { ok: false, status: 500, error: slackErrorMessage(err) };
  }
}
