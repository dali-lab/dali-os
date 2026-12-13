import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/infra/infra-page.server", () => ({ loadInfraPage: vi.fn() }));

import { getUserRoles } from "~/lib/roles";
import { loadInfraPage } from "~/lib/infra/infra-page.server";
import { buildInfraView } from "~/lib/infra/infra-view";
import { fleet, app, machine, branch, endpoint, neonProject } from "~/lib/infra/__tests__/fleet-fixture";
import { GET_PROJECT_INFRASTRUCTURE_TOOL, runGetProjectInfrastructure } from "../get-project-infrastructure";
import { PROJECTS_EXTRA_TOOLS } from "../index";
import type { McpCtx } from "~/mcp/registry";

const ctx = { user: { id: "u1" }, scopes: ["mcp:read"], request: new Request("http://x/") } as unknown as McpCtx;

const view = buildInfraView(
  fleet({
    flyOrgSlug: "trails",
    fly: { orgSlug: "trails", apps: [app("trails-api-prod", [machine()])] },
    flyCost: { thisMonth: 14.204, lastMonth: null },
    neonOrgId: "org",
    neon: {
      orgId: "org",
      projects: [neonProject({ name: "Trails database", branches: [branch("b1", "production", { default: true })], endpoints: [endpoint("b1", "active")] })],
    },
  }),
  new Date("2026-12-02T12:00:00Z"),
);

const page = (over: Record<string, unknown> = {}) => ({
  project: { id: "p1", name: "Trails" },
  core: false,
  view,
  access: { neon: null, fly: { provider: "fly", have: 1, of: 2, missing: [{ name: "Lynn Conway", email: "lynn@example.edu" }], orgSlug: "trails" }, vault: null },
  own: { neon: null, fly: "missing", vault: null, flyOrg: "trails" },
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getUserRoles).mockResolvedValue({ isCurrentMember: true } as never);
  vi.mocked(loadInfraPage).mockResolvedValue(page() as never);
});

describe("get_project_infrastructure", () => {
  it("is a read tool behind the infra-dashboard flag", () => {
    expect(GET_PROJECT_INFRASTRUCTURE_TOOL.requiredScope).toBe("mcp:read");
    expect(PROJECTS_EXTRA_TOOLS.find((t) => t.def.name === "get_project_infrastructure")?.featureFlag).toBe("infra-dashboard");
  });

  it("refuses someone who isn't a lab member", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCurrentMember: false } as never);
    await expect(runGetProjectInfrastructure(ctx, { projectId: "p1" })).rejects.toThrow("Only lab members");
    expect(loadInfraPage).not.toHaveBeenCalled();
  });

  it("is not found when the page isn't available to the caller", async () => {
    vi.mocked(loadInfraPage).mockResolvedValue(null);
    await expect(runGetProjectInfrastructure(ctx, { projectId: "p1" })).rejects.toThrow("No infrastructure page");
  });

  it("reads through the same loader as the page, as the caller", async () => {
    await runGetProjectInfrastructure(ctx, { projectId: "p1" });
    expect(loadInfraPage).toHaveBeenCalledWith("p1", "u1", ctx.request);
  });

  it("gives a member the status, inventory, rounded cost and only their own access", async () => {
    const out = (await runGetProjectInfrastructure(ctx, { projectId: "p1" })) as Record<string, any>;
    expect(out.status).toMatchObject({ level: "ok", headline: "Everything is running" });
    expect(out.flyApps).toEqual(expect.arrayContaining([expect.objectContaining({ name: "trails-api-prod", state: "running" })]));
    expect(out.databases[0]).toMatchObject({ name: "Trails database", folded: false });
    expect(out.databases[0].branches[0]).toMatchObject({ name: "production", depth: 0, default: true });
    expect(out.cost.fly).toEqual({ thisMonthUsd: 14.2, lastMonthUsd: null });
    expect(out.yourAccess).toEqual({ neon: null, fly: "missing", vaultwarden: null });
    expect(out.teamAccess).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain("lynn@example.edu");
  });

  it("gives Core who is missing", async () => {
    vi.mocked(loadInfraPage).mockResolvedValue(page({ core: true }) as never);
    const out = (await runGetProjectInfrastructure(ctx, { projectId: "p1" })) as Record<string, any>;
    expect(out.teamAccess.fly.missing).toEqual([{ name: "Lynn Conway", email: "lynn@example.edu" }]);
    expect(out.yourAccess).toBeUndefined();
  });

  it("says when nothing is linked", async () => {
    vi.mocked(loadInfraPage).mockResolvedValue(page({ view: null }) as never);
    expect(await runGetProjectInfrastructure(ctx, { projectId: "p1" })).toEqual({ projectId: "p1", name: "Trails", configured: false });
  });
});
