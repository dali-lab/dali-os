import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { HUNT_SPOTS } from "~/activities/hunt-spots";
import { AdminForbiddenError as McpForbiddenError, AdminNotFoundError as McpNotFoundError } from "./errors";
import type { McpCtx } from "../../registry";

export const GET_ACTIVITY_TOOL = {
  name: "get_activity",
  description:
    "Read one Activity in full: its window, audience, scoring and settings. For a scavenger hunt that includes every code (value, label, clue, hint, points, spot) and the spots a code can show on. Core leads only.",
  inputSchema: {
    type: "object" as const,
    properties: { activityId: { type: "string", description: "Activity id from list_activities." } },
    required: ["activityId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

export async function runGetActivity(ctx: McpCtx, args: { activityId: string }) {
  if (!(await isCore(ctx.user.id))) {
    throw new McpForbiddenError("Only Core leads can view activities.");
  }
  const a = await prisma.activity.findUnique({ where: { id: args.activityId } });
  if (!a) throw new McpNotFoundError("Activity not found.");
  return {
    id: a.id,
    kind: a.kind,
    name: a.name,
    status: a.status,
    termId: a.termId,
    startsAt: a.startsAt.toISOString(),
    endsAt: a.endsAt.toISOString(),
    audienceEveryone: a.audienceEveryone,
    audienceRoles: a.audienceRoles,
    assignedGroupId: a.assignedGroupId,
    scoring: a.scoring,
    config: a.config,
    ...(a.kind === "scavenger_hunt" ? { spots: HUNT_SPOTS } : {}),
  };
}
