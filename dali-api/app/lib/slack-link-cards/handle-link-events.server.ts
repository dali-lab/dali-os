import type { EntityMetadata } from "@slack/web-api";
import { getFrontendUrl } from "~/lib/app-env";
import { prisma } from "~/lib/db.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getUserRoles } from "~/lib/roles";
import { slackSendAllowed } from "~/slack/lib/send-gate";
import { isInternalConversation, presentEntityDetails, unfurlEntities } from "~/slack/lib/slack-client";
import { buildEntity } from "./entity";
import { loadLinkCard, loadLinkDetails } from "./items.server";
import { linkTargetPath, parseLinkTarget } from "./link-target";

const MAX_CARDS = 5;

export type LinkSharedEvent = {
  channel: string;
  user: string;
  message_ts?: string;
  source?: string;
  links: Array<{ url: string }>;
};

export type EntityDetailsRequestedEvent = {
  user: string;
  trigger_id: string;
  entity_url: string;
  app_unfurl_url?: string;
};

async function linkedUserId(slackUserId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { slackUserId }, select: { id: true } });
  return user?.id ?? null;
}

const previewsOn = async (userId: string) =>
  isFeatureEnabled("slack-link-previews", userId, await getUserRoles(userId));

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

  const posterId = await linkedUserId(event.user);
  if (!posterId || !(await previewsOn(posterId))) return;
  if (sharedWithOtherOrgs === undefined && !(await isInternalConversation(event.channel))) return;

  const entities: EntityMetadata[] = [];
  const seen = new Set<string>();
  for (const { url, target } of links) {
    const path = linkTargetPath(target);
    if (seen.has(path) || entities.length === MAX_CARDS) continue;
    seen.add(path);
    const card = await loadLinkCard(target, posterId, event.channel, origin);
    if (card) entities.push(buildEntity({ target, card, origin, postedUrl: url }));
  }
  if (entities.length > 0) await unfurlEntities(event.channel, event.message_ts, entities);
}

export async function handleEntityDetailsRequested(event: EntityDetailsRequestedEvent): Promise<void> {
  if (!slackSendAllowed()) return;
  const refuse = (custom_title: string, custom_message: string) =>
    presentEntityDetails({ trigger_id: event.trigger_id, error: { status: "custom", custom_title, custom_message } });

  const viewerId = await linkedUserId(event.user);
  if (!viewerId) {
    return refuse("Connect Slack to DALI OS", "In DALI OS, go to Settings and click Connect Slack. Then open this again.");
  }
  if (!(await previewsOn(viewerId))) return refuse("Preview not available", "Open the link to see this in DALI OS.");

  const origin = getFrontendUrl();
  const target = parseLinkTarget(event.entity_url, origin);
  const loaded = target && (await loadLinkDetails(target, viewerId, origin));
  if (!loaded) {
    return refuse("You can't open this", "It may be private to other people, or it may have been deleted.");
  }
  await presentEntityDetails({
    trigger_id: event.trigger_id,
    metadata: buildEntity({ target, ...loaded, origin, postedUrl: event.app_unfurl_url }),
  });
}
