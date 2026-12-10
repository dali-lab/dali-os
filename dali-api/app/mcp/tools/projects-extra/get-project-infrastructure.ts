// MCP `get_project_infrastructure`: one project's infrastructure, as its page
// shows it. Same read model and role split as the page: any lab member sees
// status, inventory and cost; Core also gets who is missing from each provider,
// and a member gets only their own access.

import { getUserRoles } from "~/lib/roles";
import { loadInfraPage } from "~/lib/infra/infra-page.server";
import { statusDetail, type InfraRow } from "~/lib/infra/infra-view";
import { McpForbiddenError, McpNotFoundError } from "../../errors";
import type { McpCtx } from "../../registry";

export const GET_PROJECT_INFRASTRUCTURE_TOOL = {
  name: "get_project_infrastructure",
  description:
    "One project's cloud infrastructure, as the project's Infrastructure page shows it: overall status, Fly apps (running first; long-asleep apps folded) and each Neon database with its branches as a tree from Neon's parent links, estimated Fly and Neon cost this month and last, and requests and server errors for the last 30 days. Core also gets who on the roster is missing from Neon, Fly and Vaultwarden; a member gets their own access. Requires the infra-dashboard feature flag.",
  inputSchema: {
    type: "object" as const,
    properties: {
      projectId: { type: "string", minLength: 1, description: "Project.id, as returned by `list_projects`." },
    },
    required: ["projectId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const resource = (r: InfraRow) => ({
  name: r.name,
  kind: r.kind,
  state: r.state,
  detail: r.sub,
  summary: r.summary,
  size: r.size || null,
  members: r.members ?? null,
});
const cost = (c: { thisMonth: number; lastMonth: number | null } | null) =>
  c ? { thisMonthUsd: round2(c.thisMonth), lastMonthUsd: c.lastMonth == null ? null : round2(c.lastMonth) } : null;

export async function runGetProjectInfrastructure(ctx: McpCtx, args: { projectId: string }) {
  const roles = await getUserRoles(ctx.user.id, ctx.request);
  if (!roles.isCurrentMember) throw new McpForbiddenError("Only lab members can view project infrastructure.");
  const page = await loadInfraPage(args.projectId, ctx.user.id, ctx.request);
  if (!page) throw new McpNotFoundError("No infrastructure page for that project.");
  const { view } = page;
  if (!view) return { projectId: page.project.id, name: page.project.name, configured: false };
  const now = new Date();
  return {
    projectId: page.project.id,
    name: page.project.name,
    configured: true,
    status: { level: view.status.level, headline: view.status.line.headline, detail: statusDetail(view, now) },
    flyAsOf: view.flyStaleSince,
    checkedAt: view.checkedAt,
    flyApps: (view.fly?.rows ?? []).map(resource),
    databases: view.databases.map((db) => ({
      id: db.id,
      name: db.name,
      region: db.region,
      postgres: db.pgVersion,
      folded: db.folded,
      lastActive: db.lastActive,
      thisMonthUsd: db.thisMonth,
      branches: db.rows.map((r) => ({ ...resource(r), depth: r.depth ?? 0, default: r.badge === "Default" })),
    })),
    cost: { neon: cost(view.usage.neon), fly: cost(view.usage.fly) },
    traffic30Days: { requests: view.usage.requests30, serverErrorShare: view.usage.errorShare30 },
    ...(page.core
      ? { teamAccess: page.access }
      : { yourAccess: page.own ? { neon: page.own.neon, fly: page.own.fly, vaultwarden: page.own.vault } : null }),
  };
}
