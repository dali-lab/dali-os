import { prisma } from "~/lib/db.server";
import { readDocAsBlocks } from "~/collab/read";
import { blocksToMarkdown } from "~/collab/blocknote-server";
import { resourcesRoomName } from "~/collab/roomName";
import { checkHubMove, loadHubAccess, ledDomainIds, resourcesViewer, type HubAccess } from "~/resources/lib/resources.server";
import { HUB_EXISTS, LAB_WIDE_HUB } from "~/resources/lib/hubs";
import type { McpCtx } from "../../registry";
import { setResourcesPagePublished, updateResourcesPageBanner } from "~/resources/lib/resources-page.server";
import { McpError, McpForbiddenError, McpInvalidError, McpNotFoundError, requireForAction } from "../../errors";
import { TEXT_PAGE_LIMITS, pageProps, pageText, type PageArgs } from "../../pagination";

const hubUrl = (id: string) => `/resources/${id}`;

const hubRef = {
  hubId: { type: "string", minLength: 1, description: "A hub id from list_resources_pages." },
  domainId: { type: "string", minLength: 1, description: "A domain id from list_domains. Used when hubId is not given." },
};

type HubRef = { hubId?: string; domainId?: string };

async function requireHub(ctx: McpCtx, ref: HubRef): Promise<HubAccess> {
  if (!ref.hubId && !ref.domainId) throw new McpInvalidError("Pass hubId or domainId.");
  const access = await loadHubAccess(ctx.user.id, ref, ctx.request);
  if (!access) throw new McpNotFoundError("Resources page not found");
  return access;
}

export const LIST_RESOURCES_PAGES_TOOL = {
  name: "list_resources_pages",
  description:
    "List the Resources pages you can open: id, domain (null for a lab-wide hub), title, description, whether it is published, whether you can edit it, and its URL. Each domain has at most one hub; Core can add lab-wide hubs. Everyone sees published hubs; drafts show only to Core, the hub's creator and the leads of its domain.",
  inputSchema: { type: "object" as const, properties: {}, additionalProperties: false },
  requiredScope: "mcp:read" as const,
};

export async function runListResourcesPages(ctx: McpCtx) {
  const userId = ctx.user.id;
  const viewer = await resourcesViewer(userId, ctx.request);
  if (!viewer) throw new McpNotFoundError("Resources is not available to you");
  const led = viewer.core ? [] : await ledDomainIds(userId);
  const rows = await prisma.resourcesPage.findMany({
    where: viewer.core
      ? {}
      : {
          OR: [
            { publishedAt: { not: null } },
            { createdById: userId },
            ...(led.length ? [{ domainId: { in: led } }] : []),
          ],
        },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      title: true,
      description: true,
      publishedAt: true,
      domainId: true,
      createdById: true,
      domain: { select: { displayName: true } },
    },
  });
  return {
    hubs: rows.map((r) => ({
      id: r.id,
      domainId: r.domainId,
      domain: r.domain?.displayName ?? null,
      title: r.title,
      description: r.description,
      published: r.publishedAt !== null,
      canEdit: viewer.core || r.createdById === userId || (r.domainId !== null && led.includes(r.domainId)),
      url: hubUrl(r.id),
    })),
  };
}

export const GET_RESOURCES_PAGE_TOOL = {
  name: "get_resources_page",
  description:
    "One Resources page: title, description, domain (null for a lab-wide hub), published state and its page as Markdown. Pass hubId or domainId. A draft hub is not found unless you can edit it. To change part of the page, use edit_content with target { type: 'resourcesPage', id: hubId }. Long pages come back in chunks of limit characters: pass page.nextCursor as cursor until page.hasMore is false.",
  inputSchema: {
    type: "object" as const,
    properties: { ...hubRef, ...pageProps(TEXT_PAGE_LIMITS) },
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

export async function runGetResourcesPage(ctx: McpCtx, input: HubRef & PageArgs) {
  const { hub, canEdit } = await requireHub(ctx, input);
  const blocks = await readDocAsBlocks(resourcesRoomName(hub.id));
  const full = blocks.length ? await blocksToMarkdown(blocks, { inlineRefs: true }) : "";
  const { text: markdown, page } = pageText(full, input);
  return {
    id: hub.id,
    title: hub.title,
    description: hub.description,
    domainId: hub.domainId,
    domain: hub.domain?.displayName ?? null,
    published: hub.publishedAt !== null,
    canEdit,
    url: hubUrl(hub.id),
    markdown,
    page,
  };
}

const MAX_TITLE = 120;

export const MANAGE_RESOURCES_PAGE_TOOL = {
  name: "manage_resources_page",
  description:
    "Change a Resources hub's details. Actions: rename (title, up to 120 characters), publish (all members see it), unpublish (back to a draft only its editors see), move (to toDomainId, a domain id from list_domains, or 'lab-wide'; Core can pick any domain without a hub or lab-wide, a lead only domains they lead; the new domain's leads can then edit it). Only Core, the hub's creator and the leads of its domain this term can change a hub. To edit the page itself, use edit_content with target { type: 'resourcesPage', id: hubId }.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: { type: "string", enum: ["rename", "publish", "unpublish", "move"] },
      ...hubRef,
      title: { type: "string", minLength: 1, maxLength: MAX_TITLE, description: "For rename." },
      toDomainId: { type: "string", minLength: 1, description: "For move: a domain id from list_domains, or 'lab-wide'." },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

type ManageInput = HubRef & { action: "rename" | "publish" | "unpublish" | "move"; title?: string; toDomainId?: string };

const ACTION_REQUIRED: Record<ManageInput["action"], string[]> = {
  rename: ["title"],
  publish: [],
  unpublish: [],
  move: ["toDomainId"],
};

export async function runManageResourcesPage(ctx: McpCtx, input: ManageInput) {
  requireForAction(input.action, input as Record<string, unknown>, ACTION_REQUIRED);
  const title = input.action === "rename" ? input.title!.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE) : null;
  if (input.action === "rename" && !title) throw new McpInvalidError("Title is required");
  const { hub, canEdit, core } = await requireHub(ctx, input);
  if (!canEdit) throw new McpForbiddenError();
  const args = { actorId: ctx.user.id, pageId: hub.id, request: ctx.request };
  if (input.action === "move") return moveHub(hub, core, args, input.toDomainId!);
  if (title) {
    await updateResourcesPageBanner({ ...args, title, description: hub.description, coverUrl: hub.coverUrl });
  } else {
    await setResourcesPagePublished({ ...args, published: input.action === "publish" });
  }
  return {
    id: hub.id,
    title: title ?? hub.title,
    domainId: hub.domainId,
    published: title ? hub.publishedAt !== null : input.action === "publish",
    url: hubUrl(hub.id),
  };
}

async function moveHub(
  hub: HubAccess["hub"],
  core: boolean,
  args: { actorId: string; pageId: string; request: Request },
  target: string,
) {
  const done = (domainId: string | null) => ({ id: hub.id, title: hub.title, domainId, published: hub.publishedAt !== null, url: hubUrl(hub.id) });
  if (target === (hub.domainId ?? LAB_WIDE_HUB)) return done(hub.domainId);
  const checked = await checkHubMove(args.actorId, core, target);
  if ("error" in checked) throw new McpError(checked.error, checked.status);
  try {
    await updateResourcesPageBanner({ ...args, title: hub.title, description: hub.description, coverUrl: hub.coverUrl, domainId: checked.domainId });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new McpError(HUB_EXISTS, 409);
    throw e;
  }
  return done(checked.domainId);
}
