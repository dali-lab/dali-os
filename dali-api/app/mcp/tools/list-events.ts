import { EventsInputError, listEvents, MAX_LIST_LIMIT } from "~/lib/events/list.server";
import { McpInvalidError } from "../errors";
import type { McpCtx, McpTool } from "../registry";

export const LIST_EVENTS_TOOL = {
  name: "list_events",
  description:
    "Page through events, the record of changes made in DALI OS, oldest first. Pass `after` (a position from a previous response's `next`) to read what happened since; without it, returns no events and the current position to start from. Only events you could see in the app are returned. Read-only.",
  inputSchema: {
    type: "object" as const,
    properties: {
      after: { type: "string", description: "Position cursor from a previous response. Omit to start from now." },
      types: { type: "array", items: { type: "string" }, description: "Only these event types, e.g. task.status.changed." },
      limit: { type: "integer", minimum: 1, maximum: MAX_LIST_LIMIT, description: "Page size, up to 500. Default 100." },
    },
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Args = { after?: string; types?: string[]; limit?: number };

export async function runListEvents(ctx: Pick<McpCtx, "user" | "request">, args: Args) {
  try {
    return await listEvents({
      viewer: { userId: ctx.user.id },
      after: args.after,
      types: args.types,
      limit: args.limit,
      request: ctx.request,
    });
  } catch (err) {
    if (err instanceof EventsInputError) throw new McpInvalidError(err.message);
    throw err;
  }
}

export const EVENTS_TOOLS: McpTool[] = [
  { def: LIST_EVENTS_TOOL, run: (ctx, args) => runListEvents(ctx, args as Args) },
];
