import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { apiKeyUsage: { upsert: vi.fn() } } }));

import { prisma } from "~/lib/db.server";
import { publicRouteOf, recordApiKeyUsage } from "~/lib/api-key-usage.server";

const upsert = prisma.apiKeyUsage.upsert as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => vi.resetAllMocks());

describe("publicRouteOf", () => {
  it.each([
    ["https://os.test/api/v1/public/projects", "projects"],
    ["https://os.test/api/v1/public/projects/", "projects"],
    ["https://os.test/api/v1/public/projects/proj_123", "projects/:id"],
    ["https://os.test/api/v1/public/blogs/abc?x=1", "blogs/:id"],
    ["https://os.test/api/v1/public/media?key=uploads/a.png", "media"],
    ["https://os.test/api/v1/public/application-cycle", "application-cycle"],
    ["https://os.test/api/v1/public/", "other"],
    ["https://os.test/api/v1/tools", "other"],
  ])("%s -> %s", (url, route) => {
    expect(publicRouteOf(url)).toBe(route);
  });
});

describe("recordApiKeyUsage", () => {
  it("adds one to the key's row for the UTC day and route", async () => {
    upsert.mockResolvedValue({});
    await recordApiKeyUsage("key_1", "projects", new Date("2026-12-18T23:30:00-05:00"));
    expect(upsert).toHaveBeenCalledWith({
      where: { apiKeyId_day_route: { apiKeyId: "key_1", day: "2026-12-19", route: "projects" } },
      create: { apiKeyId: "key_1", day: "2026-12-19", route: "projects", count: 1 },
      update: { count: { increment: 1 } },
    });
  });
});
