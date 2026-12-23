import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { addAlumsToRole } from "~/alumni/lib/outreach-initiatives.server";
import { addTaskComment } from "~/projects/lib/task-comments.server";
import { moveTask } from "~/projects/lib/task-status.server";
import { TaskUpdateError, updateTask } from "~/projects/lib/task-update.server";
import { McpForbiddenError, McpInvalidError, McpNotFoundError, requireForAction } from "../../errors";
import type { McpCtx, McpTool } from "../../registry";
import { OUTREACH_STATUS_KEYS, OUTREACH_STATUS_TO_TASK, outreachStatusLabel } from "./outreach-status";

const ACTIONS = ["create", "set_status", "set_owner", "add_note"] as const;
type Action = (typeof ACTIONS)[number];

const ACTION_REQUIRED: Record<Action, string[]> = {
  create: ["alumId", "roleId"],
  set_status: ["cardId", "status"],
  set_owner: ["cardId"],
  add_note: ["cardId", "body"],
};

export const MANAGE_OUTREACH_ALUM_TOOL = {
  name: "manage_outreach_alum",
  description: `Add alumni to outreach roles and track them. Core only. No email is sent. Pass \`action\`:
- \`create\`: add an alum to a role as a Not asked card. Requires alumId, roleId (from manage_alumni_initiative list). ownerId defaults to the caller; pass null for no owner. Fails when the alum already has an open card for the role.
- \`set_status\`: move a card to not_asked, asked, replied, confirmed or declined. Requires cardId, status. Moving to asked assigns the caller when the card has no owner.
- \`set_owner\`: set the card's owner. Requires cardId and ownerId (a user id, or null to clear).
- \`add_note\`: add a note to the card's activity. Requires cardId, body.`,
  inputSchema: {
    type: "object" as const,
    properties: {
      action: { type: "string", enum: [...ACTIONS] },
      alumId: { type: "string", minLength: 1, description: "create: the alum's user id." },
      roleId: { type: "string", minLength: 1, description: "create: the role (UserStory) id." },
      cardId: { type: "string", minLength: 1, description: "set_status, set_owner, add_note: the outreach card id." },
      status: { type: "string", enum: [...OUTREACH_STATUS_KEYS] },
      ownerId: { type: ["string", "null"], minLength: 1, description: "create, set_owner: the Core owner's user id, or null." },
      body: { type: "string", minLength: 1, maxLength: 10_000, description: "add_note: the note text." },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

type Args = {
  action?: string;
  alumId?: string;
  roleId?: string;
  cardId?: string;
  status?: string;
  ownerId?: string | null;
  body?: string;
};

async function requireOutreachCard(cardId: string) {
  const card = await prisma.task.findUnique({
    where: { id: cardId },
    select: { id: true, alumId: true, project: { select: { kind: true } } },
  });
  if (!card) throw new McpNotFoundError("Card not found");
  if (card.project.kind !== "AlumniOutreach" || !card.alumId) {
    throw new McpInvalidError("That task is not an alumni outreach card");
  }
  return card;
}

async function requireUser(userId: string, label: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw new McpNotFoundError(`${label} not found`);
}

export async function runManageOutreachAlum(ctx: McpCtx, args: Args) {
  if (!(await isCore(ctx.user.id))) throw new McpForbiddenError("Only Core members can manage alumni outreach");
  const action = String(args.action) as Action;
  if (action === "set_owner") {
    if (!args.cardId) throw new McpInvalidError("action 'set_owner' requires: cardId");
    if (args.ownerId === undefined) throw new McpInvalidError("action 'set_owner' requires: ownerId (a user id or null)");
  } else {
    requireForAction(action, args as Record<string, unknown>, ACTION_REQUIRED);
  }
  const actorId = ctx.user.id;

  switch (action) {
    case "create": {
      const alum = await prisma.user.findUnique({ where: { id: args.alumId! }, select: { id: true, membershipStatus: true } });
      if (!alum) throw new McpNotFoundError("Alum not found");
      if (alum.membershipStatus !== "Alumni") throw new McpInvalidError("That member is not an alum");
      if (args.ownerId) await requireUser(args.ownerId, "Owner");
      const result = await addAlumsToRole({
        alumIds: [alum.id],
        storyId: args.roleId!,
        actorId,
        ownerId: args.ownerId,
        request: ctx.request,
      });
      if (result.created === 0) {
        throw new McpInvalidError(
          result.skipped > 0 ? "That alum already has an open card for this role" : "The card could not be created",
        );
      }
      return { ok: true, cardId: result.taskIds[0], status: outreachStatusLabel("Todo") };
    }
    case "set_status": {
      const status = OUTREACH_STATUS_TO_TASK[args.status as keyof typeof OUTREACH_STATUS_TO_TASK];
      if (!status) throw new McpInvalidError("Unknown status");
      await requireOutreachCard(args.cardId!);
      const moved = await moveTask({ taskId: args.cardId!, actorId, status, request: ctx.request });
      return {
        ok: true,
        cardId: args.cardId,
        status: outreachStatusLabel(moved.newStatus),
        previousStatus: outreachStatusLabel(moved.previousStatus),
        autoAssignedUserId: moved.autoAssignedUserId,
      };
    }
    case "set_owner": {
      await requireOutreachCard(args.cardId!);
      if (args.ownerId) await requireUser(args.ownerId, "Owner");
      try {
        await updateTask({
          taskId: args.cardId!,
          actorId,
          patch: { assigneeUserIds: args.ownerId ? [args.ownerId] : [] },
          request: ctx.request,
        });
      } catch (err) {
        if (err instanceof TaskUpdateError) throw new McpInvalidError(err.message);
        throw err;
      }
      return { ok: true, cardId: args.cardId, ownerId: args.ownerId ?? null };
    }
    case "add_note": {
      const body = (args.body ?? "").trim();
      if (!body) throw new McpInvalidError("Note is empty");
      await requireOutreachCard(args.cardId!);
      const comment = await addTaskComment({ taskId: args.cardId!, authorId: actorId, body });
      return { ok: true, cardId: args.cardId, noteId: comment.id };
    }
    default:
      throw new McpInvalidError(`Unknown action '${action}'. Expected one of: ${ACTIONS.join(", ")}`);
  }
}

export const MANAGE_OUTREACH_ALUM_MCP_TOOL: McpTool = {
  def: MANAGE_OUTREACH_ALUM_TOOL,
  run: (ctx, args) => runManageOutreachAlum(ctx, args as Args),
};
