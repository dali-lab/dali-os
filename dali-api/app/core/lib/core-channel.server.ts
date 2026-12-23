import { prisma } from "~/lib/db.server";
import { conversationInfo } from "~/slack/lib/slack-client";

const ID = "default";

/** A Slack channel ID, from the ID itself or a channel link. */
export function parseChannelId(input: string): string | null {
  const text = input.trim();
  return /^[CG][A-Z0-9]{6,}$/.exec(text)?.[0] ?? /\/archives\/([CG][A-Z0-9]{6,})(?:[/?#]|$)/.exec(text)?.[1] ?? null;
}

export async function getCoreChannelId(): Promise<string | null> {
  const row = await prisma.coreSettings.findUnique({ where: { id: ID }, select: { slackChannelId: true } });
  return row?.slackChannelId ?? null;
}

/** Rechecks Slack each time, since a private channel can later be made public or shared. */
export async function isPrivateCoreChannel(channel: string): Promise<boolean> {
  if ((await getCoreChannelId()) !== channel) return false;
  const info = await conversationInfo(channel);
  return info !== null && info.isPrivate && !info.isShared;
}

export async function saveCoreChannel(input: string): Promise<{ ok: true } | { ok: false; error: string }> {
  let slackChannelId: string | null = null;
  if (input.trim()) {
    slackChannelId = parseChannelId(input);
    if (!slackChannelId) return { ok: false, error: "Paste the channel's link or ID from Slack." };
    const info = await conversationInfo(slackChannelId);
    if (!info) return { ok: false, error: "DALI OS can't see that channel. Add the DALI OS app to it in Slack, then try again." };
    if (info.isShared) return { ok: false, error: "That channel is shared with another organization. Pick one that isn't." };
    if (!info.isPrivate) {
      return { ok: false, error: "That channel is public, so anyone in Slack could read Core's notes. Pick a private one." };
    }
  }
  await prisma.coreSettings.upsert({ where: { id: ID }, update: { slackChannelId }, create: { id: ID, slackChannelId } });
  return { ok: true };
}
