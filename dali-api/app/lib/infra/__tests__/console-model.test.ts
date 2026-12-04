import { describe, expect, it } from "vitest";
import {
  appRemovable,
  branchIdleDays,
  buildConsole,
  buildNeedsYou,
  dailyCostSeries,
  idleBranchCandidates,
  matchDatabases,
  quotaAlerts,
  sleepyAppCandidates,
  type ConsoleInput,
} from "../console-model";
import { app, branch, day, endpoint, fleet, machine, neonProject } from "./fleet-fixture";
import type { ProjectVault } from "../vault-scope";

const now = new Date("2026-12-04T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

const ada = { userId: "u1", name: "Ada Lovelace", email: "ada@example.edu" };
const lynn = { userId: "u2", name: "Lynn Conway", email: "lynn@example.edu" };

const input = (over: Partial<ConsoleInput> = {}): ConsoleInput => ({
  projects: [],
  unlinked: [],
  unlinkedVaultGroups: [],
  knownOrgs: { fly: [], neon: [], vaultGroups: null, vaultCollections: [] },
  rosters: {},
  protectedFly: [],
  protectedNeon: [],
  orgTokenSlugs: [],
  openPrs: [],
  lastStaffed: {},
  now,
  ...over,
});

const asleep = (name: string, days: number) =>
  app(name, [machine({ appName: name, state: "stopped", lastEventAt: ago(days) })]);

const quota = (computeHours: number | null) => ({
  activeTimeSeconds: null,
  computeTimeSeconds: computeHours ? computeHours * 3600 : null,
  writtenDataBytes: null,
  dataTransferBytes: null,
  logicalSizeBytes: null,
});

describe("branchIdleDays", () => {
  const np = { endpoints: [endpoint("b1", "idle", { lastActive: ago(40) })] };
  it("counts from the compute's last activity", () => {
    expect(branchIdleDays(np, { id: "b1", createdAt: ago(100) }, now)).toBe(40);
  });
  it("is zero while a compute is running", () => {
    expect(branchIdleDays({ endpoints: [endpoint("b1", "active", { lastActive: ago(40) })] }, { id: "b1", createdAt: null }, now)).toBe(0);
  });
  it("falls back to the branch's age when it never ran, and is unknown with neither", () => {
    expect(branchIdleDays({ endpoints: [] }, { id: "b2", createdAt: ago(55) }, now)).toBe(55);
    expect(branchIdleDays({ endpoints: [] }, { id: "b2", createdAt: null }, now)).toBeNull();
  });
});

describe("idleBranchCandidates", () => {
  const db = (branches: ReturnType<typeof branch>[], endpoints = [] as ReturnType<typeof endpoint>[]) =>
    fleet({
      projectId: "p1",
      name: "Deserto",
      neonOrgId: "org",
      neonProjectIds: ["np-1"],
      neon: { orgId: "org", projects: [neonProject({ branches, endpoints })] },
    });

  it("lists branches unused for 30 days, most idle first", () => {
    const f = db(
      [branch("b0", "main", { default: true }), branch("b1", "feature-a", { createdAt: ago(35) }), branch("b2", "feature-b", { createdAt: ago(80) }), branch("b3", "fresh", { createdAt: ago(5) })],
    );
    expect(idleBranchCandidates([f], [], now).map((c) => [c.branchName, c.idleDays])).toEqual([
      ["feature-b", 80],
      ["feature-a", 35],
    ]);
  });

  it("never lists default, production or staging branches", () => {
    const f = db([
      branch("b0", "anything", { default: true, createdAt: ago(300) }),
      branch("b1", "production", { createdAt: ago(300) }),
      branch("b2", "Staging", { createdAt: ago(300) }),
      branch("b3", "main", { createdAt: ago(300) }),
      branch("b4", "old-feature", { createdAt: ago(300) }),
    ]);
    expect(idleBranchCandidates([f], [], now).map((c) => c.branchName)).toEqual(["old-feature"]);
  });

  it("skips protected databases, branches with children and branches whose compute is running", () => {
    const f = db(
      [branch("b1", "parent", { createdAt: ago(90) }), branch("b2", "child", { parentId: "b1", createdAt: ago(5) }), branch("b3", "busy", { createdAt: ago(90) })],
      [endpoint("b3", "active", { lastActive: ago(90) })],
    );
    expect(idleBranchCandidates([f], [], now)).toEqual([]);
    const g = db([branch("b1", "old", { createdAt: ago(90) })]);
    expect(idleBranchCandidates([g], ["np-1"], now)).toEqual([]);
  });

  it("ignores rows for unlinked resources and branches of unknown age", () => {
    const f = db([branch("b1", "mystery"), branch("b2", "old", { createdAt: ago(90) })]);
    expect(idleBranchCandidates([f], [], now).map((c) => c.branchName)).toEqual(["old"]);
    expect(idleBranchCandidates([{ ...f, unlinked: true }], [], now)).toEqual([]);
  });
});

describe("sleepyAppCandidates", () => {
  const f = (apps: ReturnType<typeof app>[]) => fleet({ projectId: "p1", name: "Deserto", flyOrgSlug: "deserto", fly: { orgSlug: "deserto", apps } });

  it("lists apps asleep for 90 days and skips running, recent and protected ones", () => {
    const list = sleepyAppCandidates(
      [f([asleep("old", 120), asleep("recent", 10), app("live"), asleep("dali-api-prod", 400)])],
      ["dali-api-prod"],
      now,
      new Set<number>(),
    );
    expect(list.map((c) => [c.app, c.asleepDays])).toEqual([["old", 120]]);
  });

  it("skips apps with no known sleep date", () => {
    expect(sleepyAppCandidates([f([app("empty", [])])], [], now, new Set())).toEqual([]);
  });

  it("holds preview apps whose pull request is open or unknown", () => {
    const apps = f([asleep("dali-api-pr-1714", 100), asleep("dali-api-pr-9", 100)]);
    const known = sleepyAppCandidates([apps], [], now, new Set([1714]));
    expect(known.map((c) => [c.app, c.preview, appRemovable(c)])).toEqual([
      ["dali-api-pr-1714", { pr: 1714, open: true }, false],
      ["dali-api-pr-9", { pr: 9, open: false }, true],
    ]);
    const unknown = sleepyAppCandidates([apps], [], now, null);
    expect(unknown.every((c) => !appRemovable(c))).toBe(true);
  });
});

describe("quotaAlerts", () => {
  const f = (computeHours: number, usedHours: number) =>
    fleet({
      projectId: "p1",
      name: "Custom Tours and More",
      neonOrgId: "org",
      neonProjectIds: ["np-1"],
      neon: { orgId: "org", projects: [neonProject({ name: "Tours", quota: quota(computeHours) })] },
      neonMonthUsage: { "np-1": { computeSeconds: usedHours * 3600, transferBytes: 0 } },
    });

  it.each([
    [1000, 740, 0],
    [1000, 750, 1],
    [1000, 899, 1],
    [1000, 900, 1],
    [1000, 1000, 1],
  ])("limit %i, used %i gives %i alert", (limit, used, n) => {
    expect(quotaAlerts([f(limit, used)])).toHaveLength(n);
  });

  it("reports the highest threshold crossed", () => {
    expect(quotaAlerts([f(1000, 760)])[0].threshold).toBe(75);
    expect(quotaAlerts([f(1000, 920)])[0].threshold).toBe(90);
  });

  it("names transfer when that limit binds", () => {
    const g = f(1000, 10);
    g.neon!.projects[0].quota.dataTransferBytes = 100e9;
    g.neonMonthUsage["np-1"].transferBytes = 80e9;
    expect(quotaAlerts([g])[0].detail).toMatchObject({ kind: "transfer", used: 80, limit: 100 });
  });

  it("counts a database shared by two rows once", () => {
    expect(quotaAlerts([f(1000, 800), f(1000, 800)])).toHaveLength(1);
  });
});

describe("Needs you: access", () => {
  const vault = (over: Partial<ProjectVault> = {}): ProjectVault => ({
    group: { id: "g1", name: "Trails", externalId: null },
    members: [],
    collections: [],
    missing: [],
    noEmail: [],
    awaitingConfirm: 0,
    ...over,
  });
  const member = (email: string, over: Record<string, unknown> = {}) => ({
    id: email,
    email,
    name: null,
    status: 2 as const,
    type: 2,
    twoFactorEnabled: true,
    staffed: true,
    ...over,
  });
  const trails = (over = {}) => fleet({ projectId: "p1", name: "Trail conditions map", vaultOrgUrl: "https://vault.example.edu/#/organizations/o", ...over });

  it("lists someone missing from the project's Fly org with the invite link and emails", () => {
    const p = trails({ flyOrgSlug: "trails-map", fly: { orgSlug: "trails-map", apps: [], memberEmails: ["ada@example.edu"] } });
    const [item] = buildNeedsYou(input({ projects: [p], rosters: { p1: [ada, lynn] } }));
    expect(item).toMatchObject({ tag: "Access", title: "Lynn Conway isn't in the trails-map Fly org", subtitle: "Trail conditions map", projectId: "p1" });
    expect(item.action).toEqual({ kind: "fly-invite", href: "https://fly.io/dashboard/trails-map/members", emails: ["lynn@example.edu"] });
  });

  it("says nothing about Fly when the org's members couldn't be read", () => {
    const p = trails({ flyOrgSlug: "trails-map", fly: { orgSlug: "trails-map", apps: [] } });
    expect(buildNeedsYou(input({ projects: [p], rosters: { p1: [ada] } }))).toEqual([]);
  });

  it("names several people missing from the Fly org", () => {
    const p = trails({ flyOrgSlug: "trails-map", fly: { orgSlug: "trails-map", apps: [], memberEmails: [] } });
    const [item] = buildNeedsYou(input({ projects: [p], rosters: { p1: [ada, lynn] } }));
    expect(item.title).toBe("2 people aren't in the trails-map Fly org");
    expect(item.subtitle).toBe("Ada Lovelace and Lynn Conway · Trail conditions map");
  });

  it("lists people no longer staffed who are still in a group, never org managers", () => {
    const p = trails({
      vaultwardenGroupId: "g1",
      vault: vault({
        members: [member("alan@example.edu", { staffed: false, name: "Alan Kay" }), member("boss@example.edu", { staffed: false, type: 1 }), member("ada@example.edu")],
      }),
    });
    const item = buildNeedsYou(input({ projects: [p], rosters: { p1: [ada] }, lastStaffed: { "p1:alan@example.edu": "26S" } }))[0];
    expect(item.title).toBe("1 person no longer staffed is still in a Vaultwarden group");
    expect(item.action).toEqual({
      kind: "vault-remove",
      people: [{ projectId: "p1", projectName: "Trail conditions map", name: "Alan Kay", email: "alan@example.edu", lastTerm: "26S" }],
    });
  });

  it("lists staffed people who haven't confirmed, with the web vault link", () => {
    const p = trails({ vault: vault({ members: [member("ada@example.edu", { status: 1 }), member("lynn@example.edu", { status: 0 }), member("x@example.edu", { status: -1 })] }) });
    const item = buildNeedsYou(input({ projects: [p], rosters: { p1: [ada, lynn] } })).find((i) => i.id === "vault-unconfirmed")!;
    expect(item.title).toBe("2 people aren't confirmed in Vaultwarden yet");
    expect(item.subtitle).toBe("Ada Lovelace and 1 other · Trail conditions map");
    expect(item.action).toEqual({ kind: "vault-open", href: "https://vault.example.edu/#/organizations/o/members" });
  });

  it("counts staffed people missing from their group and totals Add across projects", () => {
    const a = trails({ vault: vault({ missing: [ada, lynn] }) });
    const b = fleet({ projectId: "p2", name: "Deserto", vault: vault({ missing: [ada] }) });
    const item = buildNeedsYou(input({ projects: [a, b], rosters: {} })).find((i) => i.id === "vault-missing")!;
    expect(item.title).toBe("3 staffed people aren't in their project's Vaultwarden group");
    expect(item.subtitle).toBe("Trail conditions map 2, Deserto 1");
    expect(item.action).toMatchObject({ kind: "vault-add", projects: [{ projectId: "p1", count: 2 }, { projectId: "p2", count: 1 }] });
  });
});

describe("Needs you: limits", () => {
  const tours = (used: number, limit = 1000) =>
    fleet({
      projectId: "p1",
      name: "Custom Tours and More",
      neonOrgId: "org",
      neonProjectIds: ["np-1"],
      neon: { orgId: "org", projects: [neonProject({ name: "Tours", quota: quota(limit) })] },
      neonMonthUsage: { "np-1": { computeSeconds: used * 3600, transferBytes: 0 } },
    });

  it("offers Raise limit at 75 percent and above", () => {
    const [item] = buildNeedsYou(input({ projects: [tours(820)] }));
    expect(item).toMatchObject({
      tag: "Limit",
      title: "The Tours database is at 82% of its compute limit",
      subtitle: "Custom Tours and More · 820 of 1,000 CU-hours · resets Jan 1",
    });
    expect(item.action).toEqual({ kind: "raise-limit", projectId: "p1", database: { id: "np-1", name: "Tours", limitHours: 1000 } });
  });

  it("says a stopped database is stopped", () => {
    expect(buildNeedsYou(input({ projects: [tours(1000)] }))[0].title).toBe("The Tours database is stopped by its compute limit");
  });

  it("stays quiet below 75 percent", () => {
    expect(buildNeedsYou(input({ projects: [tours(700)] }))).toEqual([]);
  });
});

describe("Needs you: cleanup", () => {
  const deserto = fleet({
    projectId: "p1",
    name: "Deserto",
    neonOrgId: "org",
    neonProjectIds: ["np-1"],
    neon: { orgId: "org", projects: [neonProject({ name: "Deserto db", branches: [branch("b0", "main", { default: true }), branch("b1", "a", { createdAt: ago(60) }), branch("b2", "b", { createdAt: ago(70) })] })] },
    flyOrgSlug: "deserto",
    fly: { orgSlug: "deserto", apps: [asleep("deserto-web", 120), asleep("dali-api-pr-5", 200)] },
  });

  it("groups idle branches by project", () => {
    const item = buildNeedsYou(input({ projects: [deserto], protectedFly: [] })).find((i) => i.id === "cleanup-branches:p1")!;
    expect(item).toMatchObject({ tag: "Cleanup", title: "2 branches unused for 30+ days", subtitle: "Deserto · 1 database" });
    expect(item.action).toMatchObject({ kind: "cleanup-branches", projectId: "p1", databases: [{ neonProjectId: "np-1", branches: [{ id: "b2" }, { id: "b1" }] }] });
  });

  it("groups asleep apps across projects and counts a held preview", () => {
    const other = fleet({ projectId: "p2", name: "BRIC Games", flyOrgSlug: "bric", fly: { orgSlug: "bric", apps: [asleep("bric-web", 95)] } });
    const item = buildNeedsYou(input({ projects: [deserto, other], openPrs: [5] })).find((i) => i.id === "cleanup-apps")!;
    expect(item.title).toBe("3 Fly apps asleep for 90+ days");
    expect(item.subtitle).toBe("Deserto 2, BRIC Games 1");
    const apps = (item.action as { apps: { app: string; preview: unknown }[] }).apps;
    expect(apps.find((a) => a.app === "dali-api-pr-5")?.preview).toEqual({ pr: 5, open: true });
  });

  it("leaves protected apps out", () => {
    const item = buildNeedsYou(input({ projects: [deserto], protectedFly: ["deserto-web", "dali-api-pr-5"] })).find((i) => i.id === "cleanup-apps");
    expect(item).toBeUndefined();
  });
});

describe("Needs you: no owner", () => {
  const trails = fleet({ projectId: "p1", name: "Trail conditions map", neonOrgId: "org", neonProjectIds: ["np-1"] });
  const neonOrg = { orgId: "org", resources: [{ id: "np-1", name: "Trails" }, { id: "np-2", name: "Deserto" }, { id: "np-3", name: "Mystery" }] };

  it("matches unlinked databases to projects by name", () => {
    const deserto = fleet({ projectId: "p2", name: "Deserto" });
    const { unlinked, matches } = matchDatabases([neonOrg], [trails, deserto]);
    expect(unlinked).toBe(2);
    expect(matches).toEqual([{ neonProjectId: "np-2", databaseName: "Deserto", neonOrgId: "org", projectId: "p2", projectName: "Deserto" }]);
  });

  it("won't match a project that uses a different Neon org", () => {
    const deserto = fleet({ projectId: "p2", name: "Deserto", neonOrgId: "other" });
    expect(matchDatabases([neonOrg], [trails, deserto]).matches).toEqual([]);
  });

  it("reports unlinked databases with the number that match", () => {
    const deserto = fleet({ projectId: "p2", name: "Deserto" });
    const item = buildNeedsYou(input({ projects: [trails, deserto], knownOrgs: { fly: [], neon: [neonOrg], vaultGroups: null, vaultCollections: [] } }))[0];
    expect(item).toMatchObject({ tag: "No owner", title: "2 databases aren't linked to a project", subtitle: "Shared Neon org · 1 matches a project by name" });
    expect(item.action).toMatchObject({ kind: "assign-databases", unlinked: 2 });
  });

  it("lists Fly orgs with a token and no project, and projects whose org has no token", () => {
    const custom = fleet({ projectId: "p3", name: "Custom Tours" });
    const bare = fleet({ projectId: "p4", name: "Ultrasound", flyOrgSlug: "ultrasound-education", hasFlyReadToken: false });
    const [item] = buildNeedsYou(input({ projects: [custom, bare], orgTokenSlugs: ["custom-tours", "ultrasound-education"] }));
    expect(item.title).toBe("2 Fly orgs need linking");
    expect(item.action).toEqual({
      kind: "link-fly-orgs",
      orgs: [
        { orgSlug: "custom-tours", projectId: "p3", projectName: "Custom Tours", reason: "no-project" },
        { orgSlug: "ultrasound-education", projectId: "p4", projectName: "Ultrasound", reason: "no-token" },
      ],
    });
  });

  it("counts Vaultwarden groups no project links, without matching names", () => {
    const [item] = buildNeedsYou(input({ unlinkedVaultGroups: [{ id: "g9", name: "Old group", memberCount: 3 }] }));
    expect(item).toMatchObject({ tag: "No owner", title: "1 Vaultwarden group isn't linked to a project", subtitle: "Lab Vaultwarden org" });
  });
});

describe("buildConsole", () => {
  const costly = (id: string, name: string, lastMonth: number, over = {}) =>
    fleet({
      projectId: id,
      name,
      neonOrgId: "org",
      neonCost: { plan: "launch", thisMonth: 1, lastMonth, byProject: {} },
      ...over,
    });

  it("sorts projects by last month's cost and totals it", () => {
    const view = buildConsole(input({ projects: [costly("a", "Alpha", 10), costly("b", "Bravo", 40), fleet({ projectId: "c", name: "Charlie", neonOrgId: "org" })] }));
    expect(view.rows.map((r) => [r.name, r.lastMonth])).toEqual([["Bravo", 40], ["Alpha", 10], ["Charlie", null]]);
    expect(view.figures.lastMonth).toBe(50);
    expect(view.figures.projectsWithInfra).toBe(3);
  });

  it("adds Fly cost to Neon cost", () => {
    const view = buildConsole(input({ projects: [costly("a", "Alpha", 10, { flyCost: { thisMonth: 1, lastMonth: 5 } })] }));
    expect(view.rows[0].lastMonth).toBe(15);
  });

  it("collapses projects without infrastructure into one list", () => {
    const view = buildConsole(input({ projects: [costly("a", "Alpha", 10), fleet({ projectId: "z", name: "Classmoji" })] }));
    expect(view.rows).toHaveLength(1);
    expect(view.withoutInfra).toEqual([{ projectId: "z", name: "Classmoji" }]);
  });

  it("counts running Fly apps across projects and unlinked rows once", () => {
    const shared = app("web");
    const a = fleet({ projectId: "a", name: "Alpha", flyOrgSlug: "o", fly: { orgSlug: "o", apps: [shared, asleep("old", 3)] } });
    const orphan = fleet({ projectId: "u", name: "Not linked", unlinked: true, fly: { orgSlug: "o", apps: [app("web"), app("extra")] } });
    const { figures } = buildConsole(input({ projects: [a], unlinked: [orphan] }));
    expect(figures).toMatchObject({ flyRunning: 2, flyTotal: 3 });
  });

  it("marks the protected project and describes what's wrong on a second line", () => {
    const prod = fleet({
      projectId: "p",
      name: "DALI OS",
      flyOrgSlug: "dali-os",
      fly: { orgSlug: "dali-os", apps: [app("dali-api-prod"), asleep("scratch", 2)] },
    });
    const [row] = buildConsole(input({ projects: [prod], protectedFly: ["dali-api-prod"] })).rows;
    expect(row).toMatchObject({ isProtected: true, apps: "2 · 1 running", icon: "ok", note: null });
  });

  it("shows a moon for a project whose apps all sleep, and the database wording", () => {
    const bric = fleet({
      projectId: "b",
      name: "BRIC Games",
      flyOrgSlug: "bric",
      fly: { orgSlug: "bric", apps: [asleep("bric-web", 3)] },
      neonOrgId: "org",
      neon: { orgId: "org", projects: [neonProject({ branches: [branch("b0", "main", { default: true }), branch("b1", "x", { createdAt: ago(1) })] })] },
    });
    const [row] = buildConsole(input({ projects: [bric] })).rows;
    expect(row).toMatchObject({ icon: "asleep", apps: "1 · asleep", databases: "1 · 2 branches" });
  });

  it("notes unused branches under a project that is otherwise fine", () => {
    const p = fleet({
      projectId: "d",
      name: "Deserto",
      neonOrgId: "org",
      neonProjectIds: ["np-1"],
      neon: { orgId: "org", projects: [neonProject({ branches: [branch("b1", "a", { createdAt: ago(60) })] })] },
    });
    expect(buildConsole(input({ projects: [p] })).rows[0].note).toBe("1 unused branch to review");
  });

  it("counts Needs you items in the figures", () => {
    const view = buildConsole(input({ unlinkedVaultGroups: [{ id: "g", name: "Old", memberCount: 1 }] }));
    expect(view.figures.needsYou).toBe(1);
  });
});

describe("dailyCostSeries", () => {
  it("adds Neon compute and Fly machine hours per day over the last 30 days", () => {
    const p = fleet({
      neonPlan: "launch",
      neonDaily: [
        { day: "2026-12-01", compute_unit_seconds: 3600 * 10, public_network_transfer_bytes: 0 },
        { day: "2026-09-01", compute_unit_seconds: 3600, public_network_transfer_bytes: 0 },
      ],
      fly: { orgSlug: "o", apps: [app("web", [machine({ cpuKind: "shared", cpus: 1, memoryMb: 256 })])] },
      flyDaily: [day("2026-12-01", "web", { machine_hours: 24 })],
    });
    const series = dailyCostSeries(p, now);
    expect(series).toHaveLength(1);
    expect(series[0].at).toBe("2026-12-01");
    expect(series[0].value).toBeCloseTo(10 * 0.106 + 24 * (2.19 / 720), 5);
  });
});
