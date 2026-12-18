import { prisma } from "~/lib/db.server";
import { readDocAsBlocks } from "~/collab/read";
import { blocksToMarkdown } from "~/collab/blocknote-server";
import { resourcesRoomName } from "~/collab/roomName";
import { loadHubAccess, ledDomainIds, resourcesViewer, type HubAccess } from "~/resources/lib/resources.server";
import type { McpCtx } from "../../registry";
import { McpInvalidError, McpNotFoundError } from "../../errors";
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
    "One Resources page: title, description, domain (null for a lab-wide hub), published state and its page as Markdown. Pass hubId or domainId. A draft hub is not found unless you can edit it. Long pages come back in chunks of limit characters: pass page.nextCursor as cursor until page.hasMore is false.",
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
