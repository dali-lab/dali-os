import { isCore } from "~/lib/roles";
import { getAlumniOutreachProject, loadOutreachExtras } from "~/alumni/lib/outreach-board.server";
import { parseInitiativeInput, saveInitiative, InitiativeError } from "~/alumni/lib/outreach-initiatives.server";
import { openSlots, roleSlots } from "~/alumni/lib/outreach-model";
import { McpError, McpForbiddenError, requireForAction } from "../../errors";
import type { McpCtx, McpTool } from "../../registry";

const ACTIONS = ["list", "create", "update"] as const;
type Action = (typeof ACTIONS)[number];

const ACTION_REQUIRED: Record<Action, string[]> = { list: [], create: ["title"], update: ["initiativeId", "title"] };

export const MANAGE_ALUMNI_INITIATIVE_TOOL = {
  name: "manage_alumni_initiative",
  description: `Read and edit alumni outreach initiatives and their roles. Core only. Pass \`action\`:
- \`list\`: every initiative with dates, owner, linked event or meeting, and roles. Each role has slots, filled (Confirmed cards) and openSlots.
- \`create\`: Requires title. Optional startsAt, endsAt (ISO dates), ownerId, communityEventId or scheduledMeetingId (not both), and roles [{title, slots}]. A role with no slots counts as 1.
- \`update\`: Requires initiativeId and title. Fields you omit are cleared, so send the whole initiative, with every role you want to keep and its id. A role left out is removed only when it has no cards.`,
  inputSchema: {
    type: "object" as const,
    properties: {
      action: { type: "string", enum: [...ACTIONS] },
      initiativeId: { type: "string", minLength: 1, description: "update: the initiative to edit." },
      title: { type: "string", minLength: 1, maxLength: 120 },
      startsAt: { type: ["string", "null"], description: "ISO date or datetime." },
      endsAt: { type: ["string", "null"], description: "ISO date or datetime." },
      ownerId: { type: ["string", "null"], minLength: 1 },
      communityEventId: { type: ["string", "null"], minLength: 1 },
      scheduledMeetingId: { type: ["string", "null"], minLength: 1 },
      roles: {
        type: "array",
        maxItems: 30,
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1, description: "An existing role's id, to rename or resize it." },
            title: { type: "string", minLength: 1, maxLength: 80 },
            slots: { type: ["integer", "null"], minimum: 1, maximum: 500 },
          },
          required: ["title"],
          additionalProperties: false,
        },
      },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

type Args = {
  action?: string;
  initiativeId?: string;
  title?: string;
  startsAt?: string | null;
  endsAt?: string | null;
  ownerId?: string | null;
  communityEventId?: string | null;
  scheduledMeetingId?: string | null;
  roles?: { id?: string; title: string; slots?: number | null }[];
};

async function listInitiatives() {
  const project = await getAlumniOutreachProject();
  const { initiatives } = await loadOutreachExtras(project.id);
  return {
    initiatives: initiatives.map((i) => ({
      id: i.id,
      title: i.title,
      startsAt: i.startsAt,
      endsAt: i.endsAt,
      owner: i.ownerId ? { id: i.ownerId, name: i.ownerName } : null,
      communityEventId: i.communityEventId,
      scheduledMeetingId: i.scheduledMeetingId,
      roles: i.roles.map((r) => ({
        id: r.id,
        title: r.title,
        slots: roleSlots(r.slots),
        filled: r.done,
        openSlots: openSlots(r.slots, r.done),
      })),
    })),
  };
}

export async function runManageAlumniInitiative(ctx: McpCtx, args: Args) {
  if (!(await isCore(ctx.user.id))) throw new McpForbiddenError("Only Core members can manage alumni initiatives");
  const action = String(args.action) as Action;
  requireForAction(action, args as Record<string, unknown>, ACTION_REQUIRED);
  if (action === "list") return listInitiatives();

  try {
    const input = parseInitiativeInput({
      id: action === "update" ? args.initiativeId : undefined,
      title: args.title,
      startsAt: args.startsAt,
      endsAt: args.endsAt,
      ownerId: args.ownerId,
      communityEventId: args.communityEventId,
      scheduledMeetingId: args.scheduledMeetingId,
      roles: args.roles,
    });
    const saved = await saveInitiative(input);
    return { ok: true, initiativeId: saved.id };
  } catch (err) {
    if (err instanceof InitiativeError) throw new McpError(err.message, err.status);
    throw err;
  }
}

export const MANAGE_ALUMNI_INITIATIVE_MCP_TOOL: McpTool = {
  def: MANAGE_ALUMNI_INITIATIVE_TOOL,
  run: (ctx, args) => runManageAlumniInitiative(ctx, args as Args),
  featureFlag: "alumni-outreach",
};
