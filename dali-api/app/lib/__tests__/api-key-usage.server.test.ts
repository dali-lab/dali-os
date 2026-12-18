import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { apiKeyUsage: { upsert: vi.fn() } } }));
vi.mock("~/mcp/registry", () => ({
  findRegistryTool: (name: string) => (name === "list_projects" ? { def: { name } } : undefined),
}));

import { prisma } from "~/lib/db.server";
import { apiRouteOf, recordApiKeyUsage } from "~/lib/api-key-usage.server";

const upsert = prisma.apiKeyUsage.upsert as unknown as ReturnType<typeof vi.fn>;
const isTool = (name: string) => name === "list_projects";

beforeEach(() => vi.resetAllMocks());

describe("apiRouteOf", () => {
  it.each([
    ["https://os.test/api/v1/public/projects", "public/projects"],
    ["https://os.test/api/v1/public/projects/", "public/projects"],
    ["https://os.test/api/v1/public/projects/proj_123", "public/projects/:id"],
    ["https://os.test/api/v1/public/blogs/abc?x=1", "public/blogs/:id"],
    ["https://os.test/api/v1/public/media?key=uploads/a.png", "public/media"],
    ["https://os.test/api/v1/public", "public"],
    ["https://os.test/api/v1/tools", "tools"],
    ["https://os.test/api/v1/tools/list_projects", "tools/list_projects"],
    ["https://os.test/api/v1/tools/made_up_tool", "tools/:unknown"],
    ["https://os.test/api/v1/events?cursor=abc", "events"],
    ["https://os.test/api/v1/whatever", "other"],
    ["https://os.test/mcp", "other"],
  ])("%s -> %s", (url, route) => {
    expect(apiRouteOf(url, isTool)).toBe(route);
  });
});

describe("recordApiKeyUsage", () => {
  it("adds one to the key's row for the UTC day and route", async () => {
    upsert.mockResolvedValue({});
    await recordApiKeyUsage("key_1", "https://os.test/api/v1/public/projects", new Date("2026-12-18T23:30:00-05:00"));
    expect(upsert).toHaveBeenCalledWith({
      where: { apiKeyId_day_route: { apiKeyId: "key_1", day: "2026-12-19", route: "public/projects" } },
      create: { apiKeyId: "key_1", day: "2026-12-19", route: "public/projects", count: 1 },
      update: { count: { increment: 1 } },
    });
  });

  it("names a tool call by its tool only when the tool exists", async () => {
    upsert.mockResolvedValue({});
    await recordApiKeyUsage("key_1", "https://os.test/api/v1/tools/list_projects");
    await recordApiKeyUsage("key_1", "https://os.test/api/v1/tools/nope");
    expect(upsert.mock.calls.map((c) => c[0].create.route)).toEqual(["tools/list_projects", "tools/:unknown"]);
  });
});
