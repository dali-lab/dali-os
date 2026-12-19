import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { isAdmin } from "~/lib/roles";
import { AdminForbiddenError, AdminNotFoundError } from "./errors";
import type { McpCtx } from "../../registry";

const RANGES = [7, 30, 90] as const;

export const LIST_API_KEY_USAGE_TOOL = {
  name: "list_api_key_usage",
  description:
    "Daily request counts for every API key on /api/v1, over the last 7, 30, or 90 days. " +
    "Routes read public/projects, public/projects/:id, tools, tools/<tool name>, tools/:unknown and events. " +
    "For each key: its owner (service account or member), totals by route and by day, and when and from which IP it was last used. " +
    "Pass apiKeyId for one key, even with no traffic. Admins only.",
  inputSchema: {
    type: "object" as const,
    properties: {
      rangeDays: { type: "number", enum: [...RANGES], description: "Look-back window in days (default: 30)." },
      apiKeyId: { type: "string", description: "Only this key." },
    },
    required: [],
    additionalProperties: false,
  },
  requiredScope: "mcp:admin" as const,
};

type Args = { rangeDays?: number; apiKeyId?: string };

function sinceDay(days: number, now: Date): string {
  return new Date(now.getTime() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
}

export async function runListApiKeyUsage(ctx: McpCtx, args: Args, now = new Date()) {
  if (!(await isAdmin(ctx.user.id))) throw new AdminForbiddenError("Only admins can view API key usage.");

  const days = (RANGES as readonly number[]).includes(args.rangeDays ?? 30) ? (args.rangeDays ?? 30) : 30;
  const since = sinceDay(days, now);

  const usage = await prisma.apiKeyUsage.findMany({
    where: { day: { gte: since }, ...(args.apiKeyId ? { apiKeyId: args.apiKeyId } : {}) },
    select: { apiKeyId: true, day: true, route: true, count: true },
    orderBy: [{ day: "asc" }, { route: "asc" }],
  });

  const keyIds = args.apiKeyId ? [args.apiKeyId] : [...new Set(usage.map((u) => u.apiKeyId))];
  const keys =
    keyIds.length === 0
      ? []
      : await prisma.apiKey.findMany({
          where: { id: { in: keyIds } },
          select: {
            id: true,
            name: true,
            prefix: true,
            lastUsedAt: true,
            lastUsedIp: true,
            revokedAt: true,
            serviceAccount: { select: { id: true, name: true, policy: true } },
            user: { select: { firstName: true, lastName: true } },
          },
        });
  if (args.apiKeyId && keys.length === 0) throw new AdminNotFoundError(`API key '${args.apiKeyId}' not found.`);

  const rows = keys.map((k) => {
    const mine = usage.filter((u) => u.apiKeyId === k.id);
    const byRoute = new Map<string, number>();
    const byDay = new Map<string, number>();
    for (const u of mine) {
      byRoute.set(u.route, (byRoute.get(u.route) ?? 0) + u.count);
      byDay.set(u.day, (byDay.get(u.day) ?? 0) + u.count);
    }
    return {
      apiKeyId: k.id,
      name: k.name,
      prefix: k.prefix,
      owner: k.serviceAccount
        ? { kind: "serviceAccount" as const, id: k.serviceAccount.id, name: k.serviceAccount.name, policy: k.serviceAccount.policy }
        : { kind: "member" as const, name: k.user ? fullName(k.user) : null },
      revoked: k.revokedAt !== null,
      lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
      lastUsedIp: k.lastUsedIp,
      requests: mine.reduce((sum, u) => sum + u.count, 0),
      byRoute: [...byRoute].map(([route, requests]) => ({ route, requests })).sort((a, b) => b.requests - a.requests),
      byDay: [...byDay].map(([day, requests]) => ({ day, requests })),
    };
  });
  rows.sort((a, b) => b.requests - a.requests);

  return { rangeDays: days, since, totalRequests: rows.reduce((sum, r) => sum + r.requests, 0), rows };
}
