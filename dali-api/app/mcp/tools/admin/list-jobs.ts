import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { JOBS, resolveJobSettings } from "~/jobs/registry";
import { jobHealth } from "~/jobs/health";
import { AdminForbiddenError as McpForbiddenError } from "./errors";
import type { McpCtx } from "../../registry";

export const LIST_JOBS_TOOL = {
  name: "list_jobs",
  description:
    "List all background jobs with their interval, settings, enabled state, health and last run (items done, failed count, note, error). Core leads only.",
  inputSchema: {
    type: "object" as const,
    properties: {},
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

export async function runListJobs(ctx: McpCtx) {
  if (!(await isCore(ctx.user.id))) {
    throw new McpForbiddenError("Only Core leads can view jobs.");
  }
  const rows = await prisma.scheduledJob.findMany();
  const rowByName = new Map(rows.map((r) => [r.name, r]));
  const now = new Date();
  const jobs = JOBS.map((def) => {
    const row = rowByName.get(def.name);
    return {
      name: def.name,
      description: def.description,
      intervalMinutes: row?.intervalMinutes ?? def.intervalMinutes,
      settings: resolveJobSettings(def, row?.settings),
      enabled: row?.enabled ?? true,
      health: row ? jobHealth(row, now) : "never",
      nextRunAt: row?.nextRunAt?.toISOString() ?? null,
      lastRunAt: row?.lastRunAt?.toISOString() ?? null,
      lastStartedAt: row?.lastStartedAt?.toISOString() ?? null,
      lastStatus: row?.lastStatus ?? null,
      lastError: row?.lastError ?? null,
      lastDurationMs: row?.lastDurationMs ?? null,
      lastItems: row?.lastItems ?? null,
      lastFailed: row?.lastFailed ?? null,
      lastNote: row?.lastNote ?? null,
    };
  });
  return { jobs };
}
