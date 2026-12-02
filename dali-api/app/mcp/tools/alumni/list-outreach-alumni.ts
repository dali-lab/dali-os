import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { USER_NAME_SELECT } from "~/lib/prisma-shapes";
import { isCore } from "~/lib/roles";
import { daysSince } from "~/alumni/lib/outreach-model";
import type { TaskStatus } from "~/projects/lib/task-board";
import { McpForbiddenError, McpInvalidError } from "../../errors";
import { pageArray, pageProps, type PageArgs } from "../../pagination";
import type { McpCtx, McpTool } from "../../registry";
import { OUTREACH_STATUS_KEYS, OUTREACH_STATUS_TO_TASK, outreachStatusLabel } from "./outreach-status";

const PAGE_LIMITS = { defaultLimit: 100, maxLimit: 500 };
const FETCH_CAP = 2000;

export const LIST_OUTREACH_ALUMNI_TOOL = {
  name: "list_outreach_alumni",
  description:
    "List alumni outreach cards (one alum on one role of an initiative). Core only. Each card has id, alum (id, name, classYear), initiative, role, status (Not asked, Asked, Replied, Confirmed, Declined), owner, lastContactedAt and daysSinceEmail. Filter by initiativeId, status, ownerId or alumId. Archived cards are left out unless includeArchived is true. Email addresses are never returned.",
  inputSchema: {
    type: "object" as const,
    properties: {
      initiativeId: { type: "string", minLength: 1 },
      status: { type: "string", enum: [...OUTREACH_STATUS_KEYS] },
      ownerId: { type: "string", minLength: 1 },
      alumId: { type: "string", minLength: 1 },
      includeArchived: { type: "boolean", description: "Add archived cards. Default false." },
      ...pageProps(PAGE_LIMITS),
    },
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Args = PageArgs & {
  initiativeId?: string;
  status?: string;
  ownerId?: string;
  alumId?: string;
  includeArchived?: boolean;
};

export async function runListOutreachAlumni(ctx: McpCtx, args: Args) {
  if (!(await isCore(ctx.user.id))) throw new McpForbiddenError("Only Core members can read alumni outreach");
  const status = args.status === undefined ? undefined : OUTREACH_STATUS_TO_TASK[args.status as keyof typeof OUTREACH_STATUS_TO_TASK];
  if (args.status !== undefined && !status) throw new McpInvalidError("Unknown status");

  const cards = await prisma.task.findMany({
    where: {
      project: { kind: "AlumniOutreach" },
      alumId: args.alumId ?? { not: null },
      ...(args.initiativeId ? { epicId: args.initiativeId } : {}),
      ...(status ? { status } : {}),
      ...(args.ownerId ? { assignees: { some: { userId: args.ownerId } } } : {}),
      ...(args.includeArchived ? {} : { archivedAt: null }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: FETCH_CAP,
    select: {
      id: true,
      status: true,
      archivedAt: true,
      lastContactedAt: true,
      alum: { select: { ...USER_NAME_SELECT, classYear: true } },
      epic: { select: { id: true, title: true } },
      story: { select: { id: true, title: true } },
      assignees: { select: { user: { select: USER_NAME_SELECT } } },
    },
  });

  const now = Date.now();
  const { rows, page } = pageArray(cards, args, PAGE_LIMITS);
  return {
    cards: rows.map((c) => {
      const owner = c.assignees[0]?.user;
      return {
        id: c.id,
        alum: c.alum ? { id: c.alum.id, name: fullName(c.alum), classYear: c.alum.classYear } : null,
        initiative: c.epic ? { id: c.epic.id, title: c.epic.title } : null,
        role: c.story ? { id: c.story.id, title: c.story.title } : null,
        status: outreachStatusLabel(c.status as TaskStatus),
        owner: owner ? { id: owner.id, name: fullName(owner) } : null,
        archived: c.archivedAt !== null,
        lastContactedAt: c.lastContactedAt?.toISOString() ?? null,
        daysSinceEmail: daysSince(c.lastContactedAt?.toISOString(), now),
      };
    }),
    page,
  };
}

export const LIST_OUTREACH_ALUMNI_MCP_TOOL: McpTool = {
  def: LIST_OUTREACH_ALUMNI_TOOL,
  run: (ctx, args) => runListOutreachAlumni(ctx, args as Args),
  featureFlag: "alumni-outreach",
};
