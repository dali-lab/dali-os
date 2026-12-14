import { beforeEach, describe, expect, it, vi } from "vitest";
import { fleet, app, machine } from "./fleet-fixture";
import type { ProjectVault } from "../vault-scope";

const { prismaMock, roles, flag, loadFleet, known, rosters, info, term } = vi.hoisted(() => ({
  prismaMock: {
    project: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    projectAssignment: { findMany: vi.fn() },
  },
  roles: vi.fn(),
  flag: vi.fn(),
  loadFleet: vi.fn(),
  known: vi.fn(),
  rosters: vi.fn(),
  info: vi.fn(),
  term: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/roles", () => ({ getUserRoles: roles, currentTerm: term }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: flag }));
vi.mock("../dashboard.server", () => ({ loadProjectInfra: loadFleet, listKnownOrgs: known }));
vi.mock("../vault-read.server", () => ({ loadVaultRosters: rosters }));
vi.mock("../project-infra.server", () => ({ getInfraProjectInfo: info }));

import { loadInfraCard, loadInfraPage } from "../infra-page.server";

const request = new Request("http://x/projects/p1/infrastructure");
const roster = [
  { userId: "u1", name: "Ada Lovelace", email: "ada@example.edu" },
  { userId: "u2", name: "Lynn Conway", email: "lynn@example.edu" },
];

const vault: ProjectVault = {
  group: { id: "g", name: "Trails", externalId: null },
  members: [
    { id: "m1", email: "ada@example.edu", name: null, status: 2, type: 2, twoFactorEnabled: true, staffed: true },
    { id: "m2", email: "alan@example.edu", name: "Alan Kay", status: 2, type: 2, twoFactorEnabled: false, staffed: false },
  ],
  collections: [{ id: "c1", externalId: null, itemCount: 4, recentUses: 2 }],
  missing: [roster[1]],
  noEmail: [],
  awaitingConfirm: 0,
};

const trails = () =>
  fleet({
    flyOrgSlug: "trails",
    fly: { orgSlug: "trails", apps: [app("trails-api-prod", [machine()])], memberEmails: ["ada@example.edu"] },
    flyFetchedAt: "2026-12-02T11:00:00Z",
    vault,
    vaultOrgUrl: "https://vault.example.edu/#/organizations/org",
    flyCost: { thisMonth: 10, lastMonth: 12 },
  });

beforeEach(() => {
  vi.resetAllMocks();
  roles.mockResolvedValue({ isCore: false });
  flag.mockResolvedValue(true);
  prismaMock.project.findUnique.mockResolvedValue({ id: "p1", name: "Trail conditions map", kind: "Standard" });
  prismaMock.user.findUnique.mockResolvedValue({ daliEmail: "Ada@Example.edu" });
  prismaMock.projectAssignment.findMany.mockResolvedValue([]);
  loadFleet.mockResolvedValue(trails());
  rosters.mockResolvedValue(new Map([["p1", roster]]));
  term.mockResolvedValue({ id: "t27w" });
  known.mockResolvedValue({ fly: [], neon: [], vaultGroups: [], vaultCollections: [{ id: "c1", name: "Collection c1" }] });
  info.mockResolvedValue({ flyOrgSlug: "trails", flyAppNames: [], neonOrgId: null, neonProjectIds: [], vaultwardenGroupId: "g", flyWholeOrg: true, infraEnabled: true, hasFlyReadToken: true, hasFlyWriteToken: true, hasFlyOrgToken: true });
});

describe("loadInfraPage access", () => {
  it("is not found while the infrastructure flag is off for the viewer", async () => {
    flag.mockResolvedValue(false);
    expect(await loadInfraPage("p1", "u1", request)).toBeNull();
    expect(loadFleet).not.toHaveBeenCalled();
  });

  it("is not found for an unknown project or a board", async () => {
    prismaMock.project.findUnique.mockResolvedValue(null);
    expect(await loadInfraPage("p1", "u1", request)).toBeNull();
    prismaMock.project.findUnique.mockResolvedValue({ id: "p1", name: "Core", kind: "CoreBoard" });
    expect(await loadInfraPage("p1", "u1", request)).toBeNull();
  });

  it("gives a member status, cost and their own access, and nothing about teammates or config", async () => {
    const page = (await loadInfraPage("p1", "u1", request))!;
    expect(page.core).toBe(false);
    expect(page.view!.usage.fly).toEqual({ thisMonth: 10, lastMonth: 12 });
    expect(page.ownLine).toContain("Fly access");
    expect(page.ownLine).toContain("Vaultwarden access");
    expect(page).toMatchObject({ access: null, vaultManage: null, config: null, knownOrgs: null });
    expect(JSON.stringify(page)).not.toContain("lynn@example.edu");
    expect(JSON.stringify(page)).not.toContain("Alan Kay");
  });

  it("matches the viewer's own address in any case", async () => {
    const page = (await loadInfraPage("p1", "u1", request))!;
    expect(page.own).toMatchObject({ fly: "ok", vault: "ok" });
  });

  it("gives a viewer who isn't staffed no access line", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ daliEmail: "stranger@example.edu" });
    const page = (await loadInfraPage("p1", "u9", request))!;
    expect(page.ownLine).toBeNull();
  });

  it("gives Core the team access rows, the manage dialog data and the config", async () => {
    roles.mockResolvedValue({ isCore: true });
    prismaMock.projectAssignment.findMany.mockResolvedValue([
      { termId: "t26s", term: { code: "26S", sortKey: 262 }, domain: { displayName: "Developer" }, user: { daliEmail: "alan@example.edu", firstName: "Alan", lastName: "Kay" } },
      { termId: "t27w", term: { code: "27W", sortKey: 271 }, domain: { displayName: "PM" }, user: { daliEmail: "ada@example.edu", firstName: "Ada", lastName: "Lovelace" } },
    ]);
    const page = (await loadInfraPage("p1", "u1", request))!;
    expect(page.access!.fly).toMatchObject({ have: 1, of: 2 });
    expect(page.access!.vault!.notInGroup.map((p) => p.name)).toEqual(["Lynn Conway"]);
    expect(page.vaultManage!.members).toEqual([
      expect.objectContaining({ name: "Ada Lovelace", role: "PM", staffed: true, lastTerm: null }),
      expect.objectContaining({ name: "Alan Kay", staffed: false, lastTerm: "26S", twoFactorEnabled: false }),
    ]);
    expect(page.vaultManage!.missing).toEqual([{ name: "Lynn Conway", email: "lynn@example.edu" }]);
    expect(page.vaultManage!.allCollections).toEqual([{ id: "c1", label: "Collection c1" }]);
    expect(page.vaultManage!.collections).toEqual([{ id: "c1", label: "Collection c1", items: 4, opens: 2 }]);
    expect(page.config).toMatchObject({ flyOrgSlug: "trails", vaultwardenGroupId: "g" });
    expect(page.vaultGroupUrl).toBe("https://vault.example.edu/#/organizations/org/groups");
  });

  it("offers Paste a new token only when Fly stopped accepting the token", async () => {
    roles.mockResolvedValue({ isCore: true });
    expect((await loadInfraPage("p1", "u1", request))!.setupFlyOrg).toBeNull();
    loadFleet.mockResolvedValue({ ...trails(), flyError: { status: 401, at: "2026-12-02T00:00:00Z" } });
    expect((await loadInfraPage("p1", "u1", request))!.setupFlyOrg).toBe("trails");
  });

  it("shows a project with nothing linked as unconfigured, with config for Admin only", async () => {
    loadFleet.mockResolvedValue(null);
    roles.mockResolvedValue({ isCore: false, isAdmin: false });
    expect(await loadInfraPage("p1", "u1", request)).toMatchObject({ configured: false, view: null, config: null, canLink: false });
    roles.mockResolvedValue({ isCore: true, isAdmin: false });
    expect(await loadInfraPage("p1", "u1", request)).toMatchObject({ core: true, canLink: false, config: null });
    roles.mockResolvedValue({ isCore: true, isAdmin: true });
    const admin = (await loadInfraPage("p1", "u1", request))!;
    expect(admin.canLink).toBe(true);
    expect(admin.config).not.toBeNull();
  });

  it("tells the page only an Admin can link, for a linked project too", async () => {
    roles.mockResolvedValue({ isCore: true, isAdmin: false });
    expect((await loadInfraPage("p1", "u1", request))!.canLink).toBe(false);
    roles.mockResolvedValue({ isCore: true, isAdmin: true });
    expect((await loadInfraPage("p1", "u1", request))!.canLink).toBe(true);
  });
});

describe("loadInfraCard", () => {
  it("is null while the flag is off and for projects with no infrastructure", async () => {
    flag.mockResolvedValue(false);
    expect(await loadInfraCard("p1", "u1", request)).toBeNull();
    flag.mockResolvedValue(true);
    loadFleet.mockResolvedValue(null);
    expect(await loadInfraCard("p1", "u1", request)).toBeNull();
  });

  it("gives Core the access counts and members only status and cost", async () => {
    const member = (await loadInfraCard("p1", "u1", request))!;
    expect(member).toMatchObject({ level: "ok", headline: "Everything is running", fly: { thisMonth: 10, lastMonth: 12 }, access: null });
    roles.mockResolvedValue({ isCore: true });
    const core = (await loadInfraCard("p1", "u1", request))!;
    expect(core.access).toEqual({ text: "Fly 1 of 2 · Vaultwarden 1 of 2 have access", complete: false });
  });
});
