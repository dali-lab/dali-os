import { describe, expect, it, vi } from "vitest";
import {
  buildInfraView,
  chartSeries,
  branchTree,
  compactCount,
  fmtShare,
  neonBranchEnv,
  relativeAgo,
  statusDetail,
} from "../infra-view";
import { app, branch, day, endpoint, fleet, machine, neonProject } from "./fleet-fixture";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const now = new Date("2026-12-02T12:00:00Z");

describe("neonBranchEnv (cleanup safety only)", () => {
  it.each([
    [{ name: "main", default: true }, "production"],
    [{ name: "staging", default: false }, "staging"],
    [{ name: "preview-pr-7", default: false }, "preview"],
    [{ name: "ada-experiment", default: false }, "dev"],
  ])("reads Neon branch %j as %s", (b, env) => {
    expect(neonBranchEnv(b)).toBe(env);
  });
});

describe("formatting", () => {
  it.each([[87_400, "87k"], [2_600_000, "2.6M"], [300, "300"], [1500, "1.5k"]])("compacts %s to %s", (n, out) => {
    expect(compactCount(n)).toBe(out);
  });

  it.each([[0, "0%"], [0.00002, "Under 0.01%"], [0.0001, "0.01%"], [0.015, "1.5%"]])("shows share %s as %s", (n, out) => {
    expect(fmtShare(n)).toBe(out);
  });

  it("says how long ago, to the unit people read", () => {
    expect(relativeAgo("2026-12-02T11:48:00Z", now)).toBe("12 min ago");
    expect(relativeAgo("2026-12-02T09:00:00Z", now)).toBe("3 h ago");
    expect(relativeAgo("2026-11-30T12:00:00Z", now)).toBe("2 days ago");
    expect(relativeAgo("2026-12-02T12:00:00Z", now)).toBe("just now");
    expect(relativeAgo(null, now)).toBeNull();
  });
});

function trails() {
  return fleet({
    flyOrgSlug: "trails",
    neonOrgId: "org",
    neonProjectIds: ["np-1"],
    flyFetchedAt: "2026-12-02T11:48:00Z",
    neonFetchedAt: "2026-12-02T11:50:00Z",
    fly: {
      orgSlug: "trails",
      apps: [
        app("trails-api-prod", [machine({ id: "1", appName: "trails-api-prod", cpus: 4, memoryMb: 2048 }), machine({ id: "2" }), machine({ id: "3", state: "stopped" })]),
        app("trails-api-staging"),
        app("trails-web-dev", [machine({ state: "stopped", lastEventAt: "2026-11-30T00:00:00Z" })]),
        app("dali-api-pr-1714", [machine({ state: "stopped", lastEventAt: "2026-09-21T00:00:00Z" })]),
        app("dali-api-pr-2089", [machine({ state: "stopped", lastEventAt: "2026-10-10T00:00:00Z" })]),
      ],
    },
    neon: {
      orgId: "org",
      projects: [
        neonProject({
          branches: [
            branch("b1", "production", { default: true, logicalSizeBytes: 121 * 1024 * 1024 }),
            branch("b2", "staging", { parentId: "b1", createdAt: "2026-10-01T00:00:00Z" }),
            branch("b3", "ada-a", { parentId: "b1", createdAt: "2026-10-02T00:00:00Z" }),
            branch("b4", "ada-b", { parentId: "b3", createdAt: "2026-10-03T00:00:00Z" }),
            branch("b5", "preview-pr-7", { parentId: "b2", createdAt: "2026-10-04T00:00:00Z" }),
          ],
          endpoints: [endpoint("b1", "active"), endpoint("b2", "idle", { lastActive: "2026-11-29T10:00:00Z" }), endpoint("b3", "idle"), endpoint("b4", "idle"), endpoint("b5", "idle")],
        }),
      ],
    },
    flyDaily: [
      day("2026-12-01", "trails-api-prod", { requests: 87_000, errors_5xx: 9 }),
      day("2026-11-28", "trails-api-staging", { memory_peak_bytes: 960, memory_total_bytes: 1000 }),
      day("2026-12-01", "trails-api-staging", { requests: 10 }),
    ],
    neonCost: { plan: "launch", thisMonth: 3.08, lastMonth: 90.57, byProject: { "np-1": 3.08 } },
    flyCost: { thisMonth: 14.2, lastMonth: 31.8 },
  });
}

describe("buildInfraView Fly apps", () => {
  const view = buildInfraView(trails(), now);
  const row = (name: string) => view.fly!.rows.find((r) => r.name === name)!;

  it("lists apps by state then traffic, never by name, with long-asleep apps folded last", () => {
    expect(view.fly!.rows.map((r) => r.name)).toEqual(["trails-api-staging", "trails-api-prod", "trails-web-dev", "2 asleep apps"]);
    expect(view.fly).toMatchObject({ org: "trails", total: 5 });
  });

  it("says how many machines run and what traffic looks like", () => {
    expect(row("trails-api-prod")).toMatchObject({
      sub: "Fly app · 2 of 3 machines running",
      summary: "87k requests a day · 0.01% errors",
      size: "shared 4x · 2 GB",
      state: "running",
    });
  });

  it("flags an app that peaked above 90% memory", () => {
    expect(row("trails-api-staging")).toMatchObject({ state: "watch", summary: "Memory peaked at 96% on Nov 28" });
  });

  it("says since when an app has been asleep", () => {
    expect(row("trails-web-dev")).toMatchObject({ state: "asleep", summary: "Asleep since Nov 30" });
  });

  it("folds apps asleep for 30+ days into one row", () => {
    expect(row("2 asleep apps")).toMatchObject({
      key: "fly:asleep",
      sub: "Asleep for 30+ days",
      summary: "dali-api-pr-1714, dali-api-pr-2089",
      members: ["dali-api-pr-1714", "dali-api-pr-2089"],
    });
  });

  it("leaves a single long-asleep app as its own row", () => {
    const f = trails();
    f.fly!.apps = f.fly!.apps.filter((a) => a.name !== "dali-api-pr-2089");
    expect(buildInfraView(f, now).fly!.rows.map((r) => r.name)).toContain("dali-api-pr-1714");
  });
});

describe("buildInfraView databases", () => {
  it("shows one block per database with its region, version and cost", () => {
    const [db] = buildInfraView(trails(), now).databases;
    expect(db).toMatchObject({ id: "np-1", name: "Trails database", branchCount: 5, thisMonth: 3.08, folded: false });
  });

  it("lists branches as a tree from Neon's parent links, default first", () => {
    const rows = buildInfraView(trails(), now).databases[0].rows;
    expect(rows.map((r) => [r.name, r.depth])).toEqual([
      ["production", 0],
      ["staging", 1],
      ["preview-pr-7", 2],
      ["ada-a", 1],
      ["ada-b", 2],
    ]);
    expect(rows[0]).toMatchObject({ badge: "Default", sub: "Neon branch · active now", state: "running", size: "0.25 to 8 CU · 121 MB" });
    expect(rows[1]).toMatchObject({ sub: "From production · active Nov 29", state: "asleep", summary: "Asleep" });
    expect(rows[3].badge).toBeUndefined();
  });

  it("files a default branch named development under nothing but its own tree", () => {
    const np = neonProject({
      branches: [branch("d", "development", { default: true }), branch("p", "production", { parentId: "d" })],
      endpoints: [endpoint("d", "idle"), endpoint("p", "idle")],
    });
    expect(branchTree(np, false).map((r) => [r.name, r.depth, r.badge ?? null])).toEqual([
      ["development", 0, "Default"],
      ["production", 1, null],
    ]);
  });

  it("treats a branch whose parent isn't in the project as a root", () => {
    const np = neonProject({ branches: [branch("x", "orphan", { parentId: "gone" })], endpoints: [] });
    expect(branchTree(np, false)).toMatchObject([{ name: "orphan", depth: 0, sub: "Neon branch" }]);
  });

  it("folds a database with nothing running when another of the project's databases is running", () => {
    const f = trails();
    f.neon!.projects.push(
      neonProject({
        id: "np-old",
        name: "Trails database",
        regionId: "aws-us-east-2",
        branches: [branch("o1", "production", { default: true })],
        endpoints: [endpoint("o1", "idle", { lastActive: "2026-11-20T00:00:00Z" })],
      }),
    );
    const dbs = buildInfraView(f, now).databases;
    expect(dbs.map((d) => [d.id, d.folded])).toEqual([
      ["np-1", false],
      ["np-old", true],
    ]);
    expect(dbs[1]).toMatchObject({ region: "us-east-2", lastActive: "2026-11-20T00:00:00Z" });
  });

  it("never folds a project's only database", () => {
    const f = trails();
    f.neon!.projects[0].endpoints = f.neon!.projects[0].endpoints.map((e) => ({ ...e, currentState: "idle" }));
    expect(buildInfraView(f, now).databases[0].folded).toBe(false);
  });
});

describe("buildInfraView status", () => {
  it("counts what to watch under an otherwise running project", () => {
    const view = buildInfraView(trails(), now);
    expect(view.status).toMatchObject({ level: "watch", line: { headline: "Everything is running", detail: "1 to watch" } });
    expect(statusDetail(view, now)).toBe("1 to watch · checked 10 min ago");
  });

  it("is down when an app has no running machine and doesn't sleep", () => {
    const f = trails();
    f.fly!.apps.push(app("trails-api-dead", [machine({ state: "stopped", autostop: false })]));
    const view = buildInfraView(f, now);
    expect(view.status).toMatchObject({ level: "down", down: ["trails-api-dead"], line: { headline: "trails-api-dead is down" } });
  });

  it("is stopped when a database used all of its compute limit", () => {
    const f = trails();
    f.neon!.projects[0].quota.computeTimeSeconds = 1000 * 3600;
    f.neonMonthUsage = { "np-1": { computeSeconds: 1000 * 3600, transferBytes: 0 } };
    const view = buildInfraView(f, now);
    expect(view.status.level).toBe("stopped");
    expect(view.status.line).toEqual({
      level: "stopped",
      headline: "The Trails database is stopped",
      detail: "1,000 of 1,000 CU-hours used · restarts Jan 1 or when the limit is raised",
    });
    expect(view.databases[0].rows[0]).toMatchObject({ state: "stopped", summary: "Stopped · compute limit reached" });
  });

  it("watches a database past 75% of its limit", () => {
    const f = trails();
    f.neon!.projects[0].quota.computeTimeSeconds = 1000 * 3600;
    f.neonMonthUsage = { "np-1": { computeSeconds: 800 * 3600, transferBytes: 0 } };
    expect(buildInfraView(f, now).status.watch).toContainEqual({ kind: "quota", project: "Trails database", share: 0.8 });
  });

  it("keeps Fly out of the status once its token stopped working", () => {
    const f = trails();
    f.flyError = { status: 401, at: "2026-12-02T10:00:00Z" };
    f.fly!.apps.push(app("trails-api-dead", [machine({ state: "stopped", autostop: false })]));
    const view = buildInfraView(f, now);
    expect(view.status.level).toBe("ok");
    expect(view.flyStaleSince).toBe("2026-12-02T11:48:00Z");
  });

  it("describes a database-only project by its databases", () => {
    const f = fleet({
      neonOrgId: "org",
      neonProjectIds: ["np-1"],
      neonFetchedAt: "2026-12-02T11:48:00Z",
      neon: { orgId: "org", projects: [neonProject({ branches: [branch("b1", "production", { default: true }), branch("b2", "staging")], endpoints: [endpoint("b1", "active")] })] },
    });
    const view = buildInfraView(f, now);
    expect(view.hasFly).toBe(false);
    expect(statusDetail(view, now)).toBe("1 database, 2 branches · checked 12 min ago");
  });
});

describe("buildInfraView usage", () => {
  it("carries cost and 30 day traffic", () => {
    const view = buildInfraView(trails(), now);
    expect(view.usage.neon).toEqual({ thisMonth: 3.08, lastMonth: 90.57 });
    expect(view.usage.fly).toEqual({ thisMonth: 14.2, lastMonth: 31.8 });
    expect(view.usage.requests30).toBe(87_010);
    expect(view.usage.errorShare30).toBeCloseTo(9 / 87_010, 8);
  });

  it("has no traffic figures without daily rows", () => {
    expect(buildInfraView(fleet({ neonOrgId: "org" }), now).usage).toMatchObject({ requests30: null, errorShare30: null });
  });
});

describe("chartSeries", () => {
  it("offers Fly tabs only for a project with Fly apps", () => {
    const f = trails();
    f.neonDaily = [{ day: "2026-12-01", compute_unit_seconds: 7200, public_network_transfer_bytes: 10 }];
    expect(Object.keys(chartSeries(f)).sort()).toEqual(["compute", "errors", "memory", "requests", "transfer"]);
    const dbOnly = fleet({ neonOrgId: "org", neonDaily: f.neonDaily });
    expect(Object.keys(chartSeries(dbOnly)).sort()).toEqual(["compute", "transfer"]);
    expect(chartSeries(dbOnly).compute).toEqual([{ day: "2026-12-01", value: 2 }]);
  });

  it("sums requests across apps and takes the busiest app's memory share", () => {
    const f = fleet({
      flyOrgSlug: "trails",
      flyDaily: [
        day("2026-12-01", "a", { requests: 10, errors_5xx: 1, memory_peak_bytes: 500, memory_total_bytes: 1000 }),
        day("2026-12-01", "b", { requests: 5, memory_peak_bytes: 900, memory_total_bytes: 1000 }),
      ],
    });
    const s = chartSeries(f);
    expect(s.requests).toEqual([{ day: "2026-12-01", value: 15 }]);
    expect(s.errors).toEqual([{ day: "2026-12-01", value: 1 }]);
    expect(s.memory).toEqual([{ day: "2026-12-01", value: 0.9 }]);
  });
});
