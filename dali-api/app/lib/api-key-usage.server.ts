import { prisma } from "~/lib/db.server";

const API_PREFIX = "/api/v1/";

export function apiRouteOf(url: string, isTool: (name: string) => boolean): string {
  const path = new URL(url).pathname;
  if (!path.startsWith(API_PREFIX)) return "other";
  const [area, name, ...rest] = path.slice(API_PREFIX.length).split("/").filter(Boolean);
  if (area === "public") {
    if (!name) return "public";
    return rest.length > 0 ? `public/${name}/:id` : `public/${name}`;
  }
  if (area === "tools") {
    if (!name) return "tools";
    return isTool(name) ? `tools/${name}` : "tools/:unknown";
  }
  if (area === "events") return "events";
  return "other";
}

export async function recordApiKeyUsage(apiKeyId: string, url: string, now = new Date()): Promise<void> {
  const { findRegistryTool } = await import("~/mcp/registry");
  const route = apiRouteOf(url, (name) => findRegistryTool(name) !== undefined);
  const day = now.toISOString().slice(0, 10);
  await prisma.apiKeyUsage.upsert({
    where: { apiKeyId_day_route: { apiKeyId, day, route } },
    create: { apiKeyId, day, route, count: 1 },
    update: { count: { increment: 1 } },
  });
}
