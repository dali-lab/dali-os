import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    apiKeyUsage: { findMany: vi.fn() },
    apiKey: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ isAdmin: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isAdmin } from "~/lib/roles";
import { LIST_API_KEY_USAGE_TOOL, runListApiKeyUsage } from "~/mcp/tools/admin/list-api-key-usage";
import { TOOL_AUDIENCE } from "~/mcp/tool-policy";
import type { McpCtx } from "~/mcp/registry";

const usageFind = prisma.apiKeyUsage.findMany as unknown as ReturnType<typeof vi.fn>;
const keyFind = prisma.apiKey.findMany as unknown as ReturnType<typeof vi.fn>;
const NOW = new Date("2026-12-18T12:00:00Z");

const ctx: McpCtx = {
  user: { id: "u-admin", daliEmail: null, dartmouthEmail: null, netId: null, firstName: "A", lastName: "B" },
  scopes: ["mcp:admin"],
  request: new Request("http://localhost/"),
};

const SITE_KEY = {
  id: "key_site",
  name: "Website prod",
  prefix: "dali_sak_ab12",
  lastUsedAt: new Date("2026-12-18T11:59:00Z"),
  lastUsedIp: "1.2.3.4",
  revokedAt: null,
  serviceAccount: { id: "sa_1", name: "dali.website", policy: "public_site" },
  user: null,
};
const OLD_KEY = { ...SITE_KEY, id: "key_old", name: "Old", revokedAt: new Date("2026-12-01T00:00:00Z"), lastUsedAt: null, lastUsedIp: null };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isAdmin).mockResolvedValue(true);
  usageFind.mockResolvedValue([
    { apiKeyId: "key_site", day: "2026-12-17", route: "projects", count: 5 },
    { apiKeyId: "key_site", day: "2026-12-17", route: "blogs/:id", count: 2 },
    { apiKeyId: "key_site", day: "2026-12-18", route: "projects", count: 3 },
    { apiKeyId: "key_old", day: "2026-12-01", route: "team", count: 1 },
  ]);
  keyFind.mockResolvedValue([OLD_KEY, SITE_KEY]);
});

describe("list_api_key_usage", () => {
  it("needs mcp:admin and is hidden from everyone but admins", () => {
    expect(LIST_API_KEY_USAGE_TOOL.requiredScope).toBe("mcp:admin");
    expect(TOOL_AUDIENCE.list_api_key_usage).toBe("admin");
  });

  it("refuses non-admins before reading usage", async () => {
    vi.mocked(isAdmin).mockResolvedValue(false);
    await expect(runListApiKeyUsage(ctx, {}, NOW)).rejects.toMatchObject({ name: "McpForbiddenError", status: 403 });
    expect(usageFind).not.toHaveBeenCalled();
  });

  it("totals each key by route and day, busiest key first", async () => {
    const out = await runListApiKeyUsage(ctx, {}, NOW);
    expect(out).toMatchObject({ rangeDays: 30, since: "2026-11-19", totalRequests: 11 });
    expect(out.rows.map((r) => r.apiKeyId)).toEqual(["key_site", "key_old"]);
    expect(out.rows[0]).toEqual({
      apiKeyId: "key_site",
      name: "Website prod",
      prefix: "dali_sak_ab12",
      owner: { kind: "serviceAccount", id: "sa_1", name: "dali.website", policy: "public_site" },
      revoked: false,
      lastUsedAt: "2026-12-18T11:59:00.000Z",
      lastUsedIp: "1.2.3.4",
      requests: 10,
      byRoute: [
        { route: "projects", requests: 8 },
        { route: "blogs/:id", requests: 2 },
      ],
      byDay: [
        { day: "2026-12-17", requests: 7 },
        { day: "2026-12-18", requests: 3 },
      ],
    });
    expect(out.rows[1]).toMatchObject({ revoked: true, lastUsedAt: null, requests: 1 });
    expect(usageFind).toHaveBeenCalledWith(expect.objectContaining({ where: { day: { gte: "2026-11-19" } } }));
    expect(keyFind).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["key_site", "key_old"] } } }));
  });

  it("accepts 7 and 90 day windows and falls back to 30 otherwise", async () => {
    expect((await runListApiKeyUsage(ctx, { rangeDays: 7 }, NOW)).since).toBe("2026-12-12");
    expect((await runListApiKeyUsage(ctx, { rangeDays: 90 }, NOW)).since).toBe("2026-09-20");
    expect((await runListApiKeyUsage(ctx, { rangeDays: 12 }, NOW)).rangeDays).toBe(30);
  });

  it("returns a named key with zero requests when it had no traffic", async () => {
    usageFind.mockResolvedValue([]);
    keyFind.mockResolvedValue([SITE_KEY]);
    const out = await runListApiKeyUsage(ctx, { apiKeyId: "key_site" }, NOW);
    expect(usageFind).toHaveBeenCalledWith(expect.objectContaining({ where: { day: { gte: "2026-11-19" }, apiKeyId: "key_site" } }));
    expect(out.rows).toEqual([expect.objectContaining({ apiKeyId: "key_site", requests: 0, byRoute: [], byDay: [] })]);
  });

  it("names a member as the owner of a personal key", async () => {
    keyFind.mockResolvedValue([{ ...SITE_KEY, serviceAccount: null, user: { firstName: "Ada", lastName: "L" } }]);
    usageFind.mockResolvedValue([{ apiKeyId: "key_site", day: "2026-12-18", route: "team", count: 1 }]);
    const out = await runListApiKeyUsage(ctx, {}, NOW);
    expect(out.rows[0].owner).toEqual({ kind: "member", name: "Ada L" });
  });

  it("404s an unknown key id", async () => {
    usageFind.mockResolvedValue([]);
    keyFind.mockResolvedValue([]);
    await expect(runListApiKeyUsage(ctx, { apiKeyId: "nope" }, NOW)).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("skips the key lookup when nothing was used and no key was named", async () => {
    usageFind.mockResolvedValue([]);
    const out = await runListApiKeyUsage(ctx, {}, NOW);
    expect(out).toEqual({ rangeDays: 30, since: "2026-11-19", totalRequests: 0, rows: [] });
    expect(keyFind).not.toHaveBeenCalled();
  });
});
