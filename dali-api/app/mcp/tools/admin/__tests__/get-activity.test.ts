import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { activity: { findUnique: vi.fn() } } }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { GET_ACTIVITY_TOOL, runGetActivity } from "~/mcp/tools/admin/get-activity";
import { HUNT_SPOTS } from "~/activities/hunt-spots";
import { TOOL_AUDIENCE } from "~/mcp/tool-policy";
import type { McpCtx } from "~/mcp/registry";

const ctx = { user: { id: "u-core" }, scopes: ["mcp:read"], request: new Request("http://localhost/") } as unknown as McpCtx;
const findUnique = prisma.activity.findUnique as ReturnType<typeof vi.fn>;

const ROW = {
  id: "act-1",
  kind: "scavenger_hunt",
  name: "27W hunt",
  status: "Draft",
  termId: "t",
  startsAt: new Date("2027-01-05T23:30:00Z"),
  endsAt: new Date("2027-01-13T01:00:00Z"),
  audienceEveryone: true,
  audienceRoles: [],
  assignedGroupId: null,
  scoring: "Individual",
  config: { codes: [{ id: "c1", value: "SMILE", label: "Gallery", spot: "gallery-react" }] },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCore).mockResolvedValue(true);
  findUnique.mockResolvedValue(ROW);
});

describe("get_activity", () => {
  it("is a Core-only read", () => {
    expect(GET_ACTIVITY_TOOL.requiredScope).toBe("mcp:read");
    expect(TOOL_AUDIENCE.get_activity).toBe("core");
  });

  it("returns a hunt's codes and the spots they can use", async () => {
    const out = await runGetActivity(ctx, { activityId: "act-1" });
    expect(out).toMatchObject({
      id: "act-1",
      startsAt: "2027-01-05T23:30:00.000Z",
      audienceEveryone: true,
      config: ROW.config,
      spots: HUNT_SPOTS,
    });
  });

  it("leaves spots off an activity that isn't a hunt", async () => {
    findUnique.mockResolvedValue({ ...ROW, kind: "theme" });
    expect(await runGetActivity(ctx, { activityId: "act-1" })).not.toHaveProperty("spots");
  });

  it("refuses a non-Core caller before reading", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(runGetActivity(ctx, { activityId: "act-1" })).rejects.toMatchObject({ name: "McpForbiddenError" });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("404s a missing activity", async () => {
    findUnique.mockResolvedValue(null);
    await expect(runGetActivity(ctx, { activityId: "nope" })).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});
