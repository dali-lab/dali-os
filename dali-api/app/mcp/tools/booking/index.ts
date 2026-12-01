// MCP tool area: booking links. Aggregated into app/mcp/registry.ts.

import type { McpCtx, McpTool, McpToolDef } from "../../registry";
import { listHostLinks } from "~/booking/lib/links.server";

export const BOOKING_LINKS_FLAG = "booking-links" as const;

export const LIST_MY_BOOKING_LINKS_DEF: McpToolDef = {
  name: "list_my_booking_links",
  description:
    "List the booking links the signed-in member owns: title, URL, kind, lengths, whether each is listed or paused, and how many bookings are coming up. Other members' links are never returned.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  requiredScope: "mcp:read",
};

export async function runListMyBookingLinks(ctx: McpCtx) {
  const links = await listHostLinks(ctx.user.id);
  return {
    links: links.map((l) => ({
      id: l.id,
      title: l.title,
      slug: l.slug,
      url: l.url,
      kind: l.kind,
      durations: l.durations,
      audience: l.audience,
      listed: l.listed,
      paused: l.pausedAt !== null,
      upcomingBookings: l.upcomingCount,
      nextBookingAt: l.nextBookingAt,
    })),
  };
}

export const BOOKING_TOOLS: McpTool[] = [
  { def: LIST_MY_BOOKING_LINKS_DEF, run: (ctx: McpCtx) => runListMyBookingLinks(ctx) } satisfies McpTool,
].map((t) => ({ ...t, featureFlag: BOOKING_LINKS_FLAG }));
