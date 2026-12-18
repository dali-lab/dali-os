import { prisma } from "~/lib/db.server";

const PUBLIC_PREFIX = "/api/v1/public/";

export function publicRouteOf(url: string): string {
  const path = new URL(url).pathname;
  if (!path.startsWith(PUBLIC_PREFIX)) return "other";
  const [first, ...rest] = path.slice(PUBLIC_PREFIX.length).split("/").filter(Boolean);
  if (!first) return "other";
  return rest.length > 0 ? `${first}/:id` : first;
}

export async function recordApiKeyUsage(apiKeyId: string, route: string, now = new Date()): Promise<void> {
  const day = now.toISOString().slice(0, 10);
  await prisma.apiKeyUsage.upsert({
    where: { apiKeyId_day_route: { apiKeyId, day, route } },
    create: { apiKeyId, day, route, count: 1 },
    update: { count: { increment: 1 } },
  });
}
