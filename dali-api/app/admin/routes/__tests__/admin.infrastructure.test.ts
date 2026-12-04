import { describe, it, expect, beforeEach, vi } from "vitest";
import { fleet } from "~/lib/infra/__tests__/fleet-fixture";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302, headers: { Location: "/login" } })) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/lib/infra/console.server", () => ({ loadConsoleInput: vi.fn() }));
vi.mock("~/lib/infra/needs-count.server", () => ({ recordNeedsYouCount: vi.fn() }));
vi.mock("~/lib/infra/crypto.server", () => ({ infraCryptoConfigured: vi.fn() }));
vi.mock("~/lib/infra/neon.server", () => ({ neonConfigured: vi.fn() }));
vi.mock("~/lib/infra/vaultwarden.server", () => ({ vaultwardenConfigured: vi.fn(), vaultwardenSyncConfigured: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { loadConsoleInput } from "~/lib/infra/console.server";
import { recordNeedsYouCount } from "~/lib/infra/needs-count.server";
import { infraCryptoConfigured } from "~/lib/infra/crypto.server";
import { neonConfigured } from "~/lib/infra/neon.server";
import { vaultwardenConfigured, vaultwardenSyncConfigured } from "~/lib/infra/vaultwarden.server";
import { loader } from "~/admin/routes/admin.infrastructure";

const load = () => loader({ request: new Request("http://x"), params: {}, context: {} } as never) as Promise<Response & Record<string, any>>;

const input = (over = {}) => ({
  projects: [
    fleet({ projectId: "p1", name: "Deserto", neonOrgId: "org" }),
    fleet({ projectId: "p2", name: "Classmoji" }),
  ],
  unlinked: [],
  unlinkedVaultGroups: [],
  knownOrgs: { fly: [], neon: [], vaultGroups: null, vaultCollections: [] },
  rosters: {},
  protectedFly: ["dali-api-prod"],
  protectedNeon: ["np-prod"],
  orgTokenSlugs: [],
  openPrs: [],
  lastStaffed: {},
  now: new Date("2026-12-04T12:00:00Z"),
  lastSweep: "2026-12-04T11:48:00Z",
  prUrls: { 5: "https://github.com/dali-lab/dali-os/pull/5" },
  ...over,
});

describe("admin.infrastructure loader", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: false } as never);
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    vi.mocked(loadConsoleInput).mockResolvedValue(input() as never);
    vi.mocked(recordNeedsYouCount).mockResolvedValue(undefined);
  });

  it("sends a signed-out viewer to sign in", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect((await load()).headers.get("Location")).toBe("/login");
    expect(loadConsoleInput).not.toHaveBeenCalled();
  });

  it("sends people who aren't Core home before reading anything", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false, isAdmin: false } as never);
    expect((await load()).headers.get("Location")).toBe("/");
    expect(loadConsoleInput).not.toHaveBeenCalled();
  });

  it("sends Core back to the Admin overview while the infra-dashboard flag is off", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    expect((await load()).headers.get("Location")).toBe("/admin");
    expect(loadConsoleInput).not.toHaveBeenCalled();
  });

  it("builds the console from the cached fleet, with every project with infrastructure ready to manage", async () => {
    const data = await load();
    expect(data.view.figures.projectsWithInfra).toBe(1);
    expect(data.view.withoutInfra).toEqual([{ projectId: "p2", name: "Classmoji" }]);
    expect(Object.keys(data.fleets)).toEqual(["p1"]);
    expect(data.linkProjects.map((p: { projectId: string }) => p.projectId)).toEqual(["p1", "p2"]);
    expect(data).toMatchObject({ lastSweep: "2026-12-04T11:48:00Z", protectedFly: ["dali-api-prod"], protectedNeon: ["np-prod"], isAdmin: false });
    expect(data.prUrls).toEqual({ 5: "https://github.com/dali-lab/dali-os/pull/5" });
  });

  it("keeps the nav count in step with what the page shows", async () => {
    vi.mocked(loadConsoleInput).mockResolvedValue(input({ unlinkedVaultGroups: [{ id: "g", name: "Old", memberCount: 1 }] }) as never);
    const data = await load();
    expect(data.view.figures.needsYou).toBe(1);
    expect(recordNeedsYouCount).toHaveBeenCalledWith(1);
  });

  it("still loads when the count can't be saved", async () => {
    vi.mocked(recordNeedsYouCount).mockRejectedValue(new Error("db down"));
    expect((await load()).view).toBeDefined();
  });

  it("reports missing setup as lasting warnings", async () => {
    vi.mocked(infraCryptoConfigured).mockReturnValue(false);
    vi.mocked(neonConfigured).mockReturnValue(true);
    vi.mocked(vaultwardenConfigured).mockReturnValue(true);
    vi.mocked(vaultwardenSyncConfigured).mockReturnValue(false);
    expect((await load()).warnings).toEqual({ crypto: true, neon: false, vaultSync: true });
  });
});
