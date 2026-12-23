import type { KnownBlock } from "@slack/web-api";
import { isPrivateCoreChannel } from "~/core/lib/core-channel.server";
import { getFrontendUrl } from "~/lib/app-env";
import { prisma } from "~/lib/db.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getUserRoles } from "~/lib/roles";
import { slackSendAllowed } from "~/slack/lib/send-gate";
import { conversationInfo, unfurlLinks } from "~/slack/lib/slack-client";
import { buildCardBlocks } from "./card-blocks";
import { loadLinkCard } from "./items.server";
import { linkTargetPath, parseLinkTarget } from "./link-target";

const MAX_CARDS = 5;

export type LinkSharedEvent = {
  channel: string;
  user: string;
  message_ts?: string;
  source?: string;
  links: Array<{ url: string }>;
};

export async function handleLinkShared(event: LinkSharedEvent, sharedWithOtherOrgs: boolean | undefined): Promise<void> {
  // A composer draft has no message yet; Slack sends the event again once it's posted.
  if (!slackSendAllowed() || !event.message_ts || event.source === "composer") return;
  if (sharedWithOtherOrgs === true) return;

  const origin = getFrontendUrl();
  const links = event.links.flatMap(({ url }) => {
    const target = parseLinkTarget(url, origin);
    return target ? [{ url, target }] : [];
  });
  if (links.length === 0) return;

  const poster = await prisma.user.findUnique({ where: { slackUserId: event.user }, select: { id: true } });
  if (!poster || !(await isFeatureEnabled("slack-link-previews", poster.id, await getUserRoles(poster.id)))) return;
  if (sharedWithOtherOrgs === undefined && (await conversationInfo(event.channel))?.isShared !== false) return;

  const inCoreChannel =
    links.some(({ target }) => target.kind === "document") && (await isPrivateCoreChannel(event.channel));
  const cards: Record<string, KnownBlock[]> = {};
  const seen = new Set<string>();
  for (const { url, target } of links) {
    const path = linkTargetPath(target);
    if (seen.has(path) || Object.keys(cards).length === MAX_CARDS) continue;
    seen.add(path);
    const card = await loadLinkCard(target, { posterId: poster.id, origin, inCoreChannel });
    if (card) cards[url] = buildCardBlocks(card, `${origin}${path}`, origin);
  }
  if (Object.keys(cards).length > 0) await unfurlLinks(event.channel, event.message_ts, cards);
}
