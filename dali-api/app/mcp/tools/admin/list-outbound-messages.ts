// MCP `list_outbound_messages` — transactional outbox viewer.
// Reuses admin.outbound-messages.tsx loader query. mcp:admin, Core leads only.

import { prisma } from "~/lib/db.server";
import { isAdmin, isCore } from "~/lib/roles";
import { outboxSearchWhere, subjectForViewer } from "~/lib/outbound-keys.server";
import { AdminForbiddenError as McpForbiddenError } from "./errors";
import type { McpCtx } from "../../registry";
import { keysetPage, keysetWindow, pageProps, type PageArgs } from "../../pagination";

const PAGE_LIMITS = { defaultLimit: 100, maxLimit: 200 };

export const LIST_OUTBOUND_MESSAGES_TOOL = {
  name: "list_outbound_messages",
  description:
    "List outbound messages from the transactional outbox, newest first. " +
    "Pass page.nextCursor as cursor to read the next page until page.hasMore is false. " +
    "Optionally filter by status or search recipient/subject/event. Subjects of sign-in and code emails are null unless you are an Admin. Core leads only.",
  inputSchema: {
    type: "object" as const,
    properties: {
      status: {
        type: "string",
        enum: ["Pending", "Sending", "Sent", "Dead", "Canceled"],
        description: "Filter by message status.",
      },
      q: {
        type: "string",
        description: "Text search across target, recipientUserId, eventType, subject.",
      },
      ...pageProps(PAGE_LIMITS),
    },
    required: [],
    additionalProperties: false,
  },
  requiredScope: "mcp:admin" as const,
};

type Args = PageArgs & { status?: string; q?: string };

export async function runListOutboundMessages(ctx: McpCtx, args: Args) {
  if (!(await isCore(ctx.user.id))) {
    throw new McpForbiddenError("Only Core leads can view outbound messages.");
  }

  const admin = await isAdmin(ctx.user.id);
  const { status, q } = args;
  const qTrim = q?.trim() ?? "";

  const window = keysetWindow(args, PAGE_LIMITS, [
    { field: "createdAt", direction: "desc", type: "date" },
  ]);
  const fetched = await prisma.outboundMessage.findMany({
    where: {
      AND: [
        {
          ...(status ? { status } : {}),
          ...outboxSearchWhere(qTrim, admin),
        },
        window.where,
      ],
    },
    orderBy: window.orderBy,
    take: window.take,
    select: {
      id: true,
      channel: true,
      status: true,
      target: true,
      recipientUserId: true,
      subject: true,
      eventType: true,
      attempts: true,
      lastError: true,
      sentAt: true,
      createdAt: true,
    },
  });
  const { rows, page } = keysetPage(fetched, window);

  return {
    page,
    messages: rows.map((r) => ({
      id: r.id,
      channel: r.channel,
      status: r.status,
      target: r.target,
      recipientUserId: r.recipientUserId,
      subject: subjectForViewer(r, admin),
      eventType: r.eventType,
      attempts: r.attempts,
      lastError: r.lastError,
      sentAt: r.sentAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}
