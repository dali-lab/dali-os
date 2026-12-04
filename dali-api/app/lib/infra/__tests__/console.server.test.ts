import { beforeEach, describe, expect, it, vi } from "vitest";
import { fleet } from "./fleet-fixture";

const { prismaMock, loadFleet, openPrs, term } = vi.hoisted(() => ({
  prismaMock: {
    infraSnapshot: { findFirst: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    infraFlyOrgToken: { findMany: vi.fn() },
    projectAssignment: { findMany: vi.fn() },
  },
  loadFleet: vi.fn(),
  openPrs: vi.fn(),
  term: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/roles", () => ({ currentTerm: term }));
vi.mock("../dashboard.server", () => ({ loadFleet }));
vi.mock("../open-prs.server", () => ({ openPullNumbers: openPrs, pullUrl: (n: number) => `https://github.com/dali-lab/dali-os/pull/${n}` }));

import { loadConsoleInput, refreshNeedsYouCount } from "../console.server";
import { recordNeedsYouCount, storedNeedsYouCount } from "../needs-count.server";

const base = { rosters: {}, unlinked: [], unlinkedVaultGroups: [], knownOrgs: { fly: [], neon: [], vaultGroups: null, vaultCollections: [] }, lastSweep: "2026-12-04T11:00:00Z", protectedFly: [], protectedNeon: [] };

beforeEach(() => {
  vi.resetAllMocks();
  loadFleet.mockResolvedValue({ ...base, projects: [] });
  prismaMock.infraFlyOrgToken.findMany.mockResolvedValue([{ orgSlug: "custom-tours" }]);
  prismaMock.projectAssignment.findMany.mockResolvedValue([]);
  prismaMock.infraSnapshot.create.mockResolvedValue({ id: "new" });
  openPrs.mockResolvedValue([5]);
  term.mockResolvedValue({ id: "t27w" });
});

describe("loadConsoleInput", () => {
  it("gathers the fleet, the saved Fly org tokens and the open pull requests", async () => {
    const input = await loadConsoleInput(new Date("2026-12-04T12:00:00Z"));
    expect(loadFleet).toHaveBeenCalledWith({ all: true });
    expect(input.orgTokenSlugs).toEqual(["custom-tours"]);
    expect(input.openPrs).toEqual([5]);
    expect(input.prUrls).toEqual({ 5: "https://github.com/dali-lab/dali-os/pull/5" });
    expect(input.lastSweep).toBe("2026-12-04T11:00:00Z");
  });

  it("keeps the latest earlier term each unstaffed person worked on a project", async () => {
    const vault = {
      group: { id: "g", name: "G", externalId: null },
      members: [{ id: "m", email: "alan@example.edu", name: "Alan Kay", status: 2, type: 2, twoFactorEnabled: true, staffed: false }],
      collections: [],
      missing: [],
      noEmail: [],
      awaitingConfirm: 0,
    };
    loadFleet.mockResolvedValue({ ...base, projects: [fleet({ projectId: "p1", vault: vault as never })] });
    prismaMock.projectAssignment.findMany.mockResolvedValue([
      { projectId: "p1", term: { code: "25F", sortKey: 1 }, user: { daliEmail: "Alan@example.edu" } },
      { projectId: "p1", term: { code: "26S", sortKey: 2 }, user: { daliEmail: "alan@example.edu" } },
    ]);
    const input = await loadConsoleInput();
    expect(input.lastStaffed).toEqual({ "p1:alan@example.edu": "26S" });
    expect(prismaMock.projectAssignment.findMany.mock.calls[0][0].where.termId).toEqual({ not: "t27w" });
  });

  it("asks for no history when nobody is unstaffed", async () => {
    await loadConsoleInput();
    expect(prismaMock.projectAssignment.findMany).not.toHaveBeenCalled();
  });
});

describe("the stored Needs you count", () => {
  it("is zero before anything is stored", async () => {
    prismaMock.infraSnapshot.findFirst.mockResolvedValue(null);
    expect(await storedNeedsYouCount()).toBe(0);
  });

  it("reads the count from the console snapshot", async () => {
    prismaMock.infraSnapshot.findFirst.mockResolvedValue({ payload: { count: 5 } });
    expect(await storedNeedsYouCount()).toBe(5);
    expect(prismaMock.infraSnapshot.findFirst.mock.calls[0][0].where).toEqual({ projectId: "infra-console", provider: "needs-you" });
  });

  it("writes a new snapshot only when the count changed, and drops the older ones", async () => {
    prismaMock.infraSnapshot.findFirst.mockResolvedValue({ payload: { count: 5 } });
    await recordNeedsYouCount(5);
    expect(prismaMock.infraSnapshot.create).not.toHaveBeenCalled();
    await recordNeedsYouCount(6);
    expect(prismaMock.infraSnapshot.create).toHaveBeenCalledWith({ data: { projectId: "infra-console", provider: "needs-you", payload: { count: 6 } } });
    expect(prismaMock.infraSnapshot.deleteMany).toHaveBeenCalledWith({ where: { projectId: "infra-console", provider: "needs-you", id: { not: "new" } } });
  });

  it("refreshes the count from the fleet", async () => {
    prismaMock.infraSnapshot.findFirst.mockResolvedValue(null);
    prismaMock.infraFlyOrgToken.findMany.mockResolvedValue([]);
    loadFleet.mockResolvedValue({ ...base, projects: [], unlinkedVaultGroups: [{ id: "g", name: "Old", memberCount: 1 }] });
    expect(await refreshNeedsYouCount()).toBe(1);
    expect(prismaMock.infraSnapshot.create.mock.calls[0][0].data.payload).toEqual({ count: 1 });
  });
});
