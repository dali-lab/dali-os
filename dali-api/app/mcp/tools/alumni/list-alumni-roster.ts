import { isCore } from "~/lib/roles";
import { loadRosterRows } from "~/alumni/lib/alumni-roster.server";
import { ROSTER_STAGES, ROSTER_STAGE_LABELS, stageCounts } from "~/alumni/lib/roster-stage";
import { McpForbiddenError, McpInvalidError } from "../../errors";
import { pageArray, pageProps, type PageArgs } from "../../pagination";
import type { McpCtx, McpTool } from "../../registry";

const PAGE_LIMITS = { defaultLimit: 100, maxLimit: 500 };

export const LIST_ALUMNI_ROSTER_TOOL = {
  name: "list_alumni_roster",
  description:
    "List alumni and how far each has got onto DALI OS. Core only. Each row has name, classYear, stage (notInvited, invited, linkExpired, signedIn, onboarded), the latest invite's batch, sent, used and expiry dates, and lastSignIn. Filter by stage, classYear or invite batch. stageCounts covers the whole roster. Email addresses are left out unless includeEmails is true.",
  inputSchema: {
    type: "object" as const,
    properties: {
      stage: { type: "string", enum: [...ROSTER_STAGES] },
      classYear: { type: "integer", minimum: 1900, maximum: 2200 },
      batch: { type: "string", minLength: 1 },
      includeEmails: { type: "boolean", description: "Add each alum's contact address. Default false." },
      ...pageProps(PAGE_LIMITS),
    },
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Args = PageArgs & { stage?: string; classYear?: number; batch?: string; includeEmails?: boolean };

export async function runListAlumniRoster(ctx: McpCtx, args: Args) {
  if (!(await isCore(ctx.user.id))) throw new McpForbiddenError("Only Core members can read the alumni roster");
  if (args.stage !== undefined && !ROSTER_STAGES.some((s) => s === args.stage)) {
    throw new McpInvalidError("Unknown stage");
  }
  const all = await loadRosterRows();
  const matching = all.filter(
    (r) =>
      (args.stage === undefined || r.stage === args.stage) &&
      (args.classYear === undefined || r.classYear === args.classYear) &&
      (args.batch === undefined || r.batch === args.batch),
  );
  const { rows, page } = pageArray(matching, args, PAGE_LIMITS);
  return {
    stageCounts: stageCounts(all.map((r) => r.stage)),
    stageLabels: ROSTER_STAGE_LABELS,
    alumni: rows.map((r) => ({
      id: r.id,
      name: r.name,
      classYear: r.classYear,
      stage: r.stage,
      batch: r.batch,
      inviteSentAt: r.inviteSentAt,
      inviteUsedAt: r.inviteUsedAt,
      inviteExpiresAt: r.inviteExpiresAt,
      lastSignIn: r.lastActiveAt,
      ...(args.includeEmails ? { contactEmail: r.contactEmail } : {}),
    })),
    page,
  };
}

export const LIST_ALUMNI_ROSTER_MCP_TOOL: McpTool = {
  def: LIST_ALUMNI_ROSTER_TOOL,
  run: (ctx, args) => runListAlumniRoster(ctx, args as Args),
  featureFlag: "alumni-outreach",
};
