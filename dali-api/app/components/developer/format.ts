import { formatInTimeZone } from "~/lib/timezone";

const DAY_MS = 86_400_000;
export const EXPIRING_SOON_DAYS = 7;

export function shortDate(iso: string, timeZone: string): string {
  return formatInTimeZone(iso, timeZone, { month: "short", day: "numeric" });
}

export function daysUntil(iso: string, now = Date.now()): number {
  return Math.ceil((new Date(iso).getTime() - now) / DAY_MS);
}

export function expiryNote(iso: string, timeZone: string, now = Date.now()): { text: string; soon: boolean } {
  const days = daysUntil(iso, now);
  if (days <= EXPIRING_SOON_DAYS) {
    return { text: days <= 1 ? "Expires today" : `Expires in ${days} days`, soon: true };
  }
  return { text: `Expires ${shortDate(iso, timeZone)}`, soon: false };
}

export function curlExample(origin: string): string {
  return [
    `DALI=${origin}`,
    `curl -X POST $DALI/api/v1/tools/list_my_tasks \\`,
    `  -H "Authorization: Bearer $DALI_KEY" \\`,
    `  -H "Content-Type: application/json" -d '{}'`,
  ].join("\n");
}

export const DEVELOPER_DOCS = {
  overview: "/docs/building/overview",
  apiKeys: "/docs/building/api-keys",
  webhooks: "/docs/building/webhooks",
} as const;
