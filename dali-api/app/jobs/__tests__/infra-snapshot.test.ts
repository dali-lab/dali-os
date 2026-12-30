import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { logError, prismaMock, listCreds, getCreds, neonMock, flyMock, syncAccess, appEnv, quotaAlerts, needsCount } = vi.hoisted(() => ({
  quotaAlerts: vi.fn(),
  needsCount: vi.fn(),
  syncAccess: vi.fn(),
  appEnv: vi.fn(),
  logError: vi.fn(),
  prismaMock: {
    infraSnapshot: { create: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn() },
    infraUsageSample: { upsert: vi.fn(), findMany: vi.fn() },
  },
  listCreds: vi.fn(),
  getCreds: vi.fn(),
  neonMock: { getNeonInventory: vi.fn(), getConsumption: vi.fn(), neonConfigured: vi.fn() },
  flyMock: {
    FlyApiError: class FlyApiError extends Error {
      constructor(
        public status: number,
        message: string,
      ) {
        super(message);
      }
    },
    getFlyInventory: vi.fn(), getFlyEgressByApp: vi.fn(), getFlyMachineHoursByApp: vi.fn(), getFlyDayByApp: vi.fn() },
}));

vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/infra/project-infra.server", () => ({
  listEnabledInfraProjectCreds: listCreds,
  getProjectInfraCreds: getCreds,
}));
vi.mock("~/lib/log.server", () => ({ logError }));
vi.mock("~/lib/infra/fly.server", () => flyMock);
vi.mock("~/lib/infra/neon-access.server", () => ({ syncProjectNeonAccess: syncAccess }));
vi.mock("~/lib/infra/quota-alerts.server", () => ({ notifyQuotaThresholds: quotaAlerts }));
vi.mock("~/lib/infra/console.server", () => ({ refreshNeedsYouCount: needsCount }));
vi.mock("~/lib/app-env", async (importOriginal) => ({ ...(await importOriginal<object>()), getAppEnv: appEnv }));
vi.mock("~/lib/infra/neon.server", () => neonMock);
const { vwMock } = vi.hoisted(() => ({ vwMock: { getVaultInventory: vi.fn(), vaultwardenConfigured: vi.fn() } }));
vi.mock("~/lib/infra/vaultwarden.server", () => vwMock);

import { adoptOrgSnapshot, flyDailyDays, refreshProjectInfra, refreshVaultSnapshot, runInfraSnapshot } from "../infra-snapshot.server";

const now = new Date("2026-10-25T12:00:00Z");
const ctx = { now, lastSuccessAt: new Date("2026-10-25T11:00:00Z"), settings: {} };

const creds = (projectId: string, neonProjectIds: string[], neonOrgId: string | null = "org-dali-1") => ({
  projectId,
  name: projectId,
  flyOrgSlug: null as string | null,
  flyAppNames: [] as string[],
  neonOrgId,
  neonProjectIds,
  flyReadToken: null as string | null,
  flyWriteToken: null,
  flyWholeOrg: false,
  infraEnabled: true,
});

const inventory = (orgId: string) => ({
  orgId,
  plan: "launch",
  projects: [
    { id: "np-a", name: "Alpha", branches: [{ id: "br-main", name: "main" }, { id: "br-pr", name: "preview-pr-7" }] },
    { id: "np-b", name: "Beta", branches: [] },
  ],
});

type Opts = { scope: string; granularity: string; from: string; projectIds?: string[] };
const sample = (projectId: string, at: string, branchId: string | null = null) => ({
  projectId,
  branchId,
  metric: "compute_unit_seconds",
  value: 3600,
  at,
  plan: "launch",
});

function consumption(opts: Opts) {
  if (opts.scope === "branches") return [sample("np-a", "2026-10-01T00:00:00Z", "br-pr")];
  if (opts.granularity === "monthly") return [sample("np-a", "2026-10-01T00:00:00Z"), sample("np-b", "2026-10-01T00:00:00Z")];
  return [sample("np-a", "2026-10-24T00:00:00Z"), sample("np-b", "2026-10-24T00:00:00Z")];
}

const upserts = () => prismaMock.infraUsageSample.upsert.mock.calls.map((c) => c[0]);
const calls = (): Opts[] => neonMock.getConsumption.mock.calls.map((c) => c[0]);

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.infraSnapshot.create.mockImplementation(async () => ({ id: "snap" }));
  vwMock.vaultwardenConfigured.mockReturnValue(false);
  syncAccess.mockResolvedValue({ invited: 0, granted: 0, revoked: 0, failed: 0, payload: { grants: {} } });
  prismaMock.infraSnapshot.findMany.mockResolvedValue([]);
  prismaMock.infraUsageSample.findMany.mockResolvedValue([]);
  appEnv.mockReturnValue("prod");
  neonMock.neonConfigured.mockReturnValue(true);
  neonMock.getNeonInventory.mockImplementation(async (orgId: string) => inventory(orgId));
  neonMock.getConsumption.mockImplementation(async (opts: Opts) => consumption(opts));
});

describe("runInfraSnapshot Neon", () => {
  it("reads each shared org once per run: daily, monthly, and branch usage", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"]), creds("p2", ["np-b"])]);
    await runInfraSnapshot(ctx);
    expect(neonMock.getNeonInventory).toHaveBeenCalledTimes(1);
    expect(calls().map((c) => `${c.scope}/${c.granularity}`)).toEqual([
      "projects/daily",
      "projects/monthly",
      "branches/monthly",
    ]);
  });

  it("fetches each distinct org", async () => {
    listCreds.mockResolvedValue([creds("p1", [], "org-1"), creds("p2", [], "org-2")]);
    await runInfraSnapshot(ctx);
    expect(neonMock.getNeonInventory.mock.calls.map((c) => c[0])).toEqual(["org-1", "org-2"]);
  });

  it("stores the whole org inventory on each project's snapshot", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"]), creds("p2", [])]);
    await runInfraSnapshot(ctx);
    const stored = prismaMock.infraSnapshot.create.mock.calls.map((c) => c[0].data);
    expect(stored.filter((s) => s.provider === "neon")).toEqual([
      { projectId: "p1", provider: "neon", payload: inventory("org-dali-1") },
      { projectId: "p2", provider: "neon", payload: inventory("org-dali-1") },
    ]);
  });

  it("writes daily, monthly, and branch rows for linked databases only", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"]), creds("p3", [])]);
    await runInfraSnapshot(ctx);
    expect(upserts().map((u) => [u.create.projectId, u.create.scopeType, u.create.scopeId, u.create.at.toISOString()])).toEqual([
      ["p1", "neon-project", "np-a", "2026-10-24T00:00:00.000Z"],
      ["p1", "neon-project-month", "np-a", "2026-10-01T00:00:00.000Z"],
      ["p1", "neon-branch-month", "np-a:br-pr", "2026-10-01T00:00:00.000Z"],
    ]);
  });

  it("names branch rows after the database and branch", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"])]);
    await runInfraSnapshot(ctx);
    expect(upserts().find((u) => u.create.scopeType === "neon-branch-month").create.scopeName).toBe("Alpha / preview-pr-7");
  });

  it("moves an existing usage row to the project now linked to it", async () => {
    listCreds.mockResolvedValue([creds("p2", ["np-a"])]);
    await runInfraSnapshot(ctx);
    expect(upserts()[0].update).toMatchObject({ projectId: "p2", value: 3600 });
  });

  it("reads branch usage for the org's databases from the start of this month", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"])]);
    await runInfraSnapshot(ctx);
    const branches = calls().find((c) => c.scope === "branches")!;
    expect(branches.projectIds).toEqual(["np-a", "np-b"]);
    expect(branches.from).toBe("2026-10-01T00:00:00.000Z");
  });

  it("re-reads only the last two days on later runs the same day", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"])]);
    await runInfraSnapshot(ctx);
    expect(calls().find((c) => c.granularity === "daily")!.from).toBe("2026-10-24T00:00:00.000Z");
  });

  it("re-reads from last month's start on the first run of a day", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"])]);
    await runInfraSnapshot({ ...ctx, lastSuccessAt: new Date("2026-10-24T23:00:00Z") });
    expect(calls().find((c) => c.granularity === "daily")!.from).toBe("2026-09-01T00:00:00.000Z");
  });

  it("caps the daily window at Neon's 60 days", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"])]);
    await runInfraSnapshot({ now: new Date("2027-01-31T12:00:00Z"), lastSuccessAt: null, settings: {} });
    expect(calls().find((c) => c.granularity === "daily")!.from).toBe("2026-12-03T00:00:00.000Z");
  });

  it("keeps the other series when one consumption read fails", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"])]);
    neonMock.getConsumption.mockImplementation(async (opts: Opts) => {
      if (opts.granularity === "daily") throw new Error("429");
      return consumption(opts);
    });
    const result = await runInfraSnapshot(ctx);
    expect(upserts().map((u) => u.create.scopeType)).toEqual(["neon-project-month", "neon-branch-month"]);
    expect(result).toMatchObject({ items: 1, failed: 0 });
  });

  it("counts each project whose Neon org could not be read", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"]), creds("p2", ["np-b"])]);
    neonMock.getNeonInventory.mockRejectedValue(new Error("Neon API 401"));
    expect(await runInfraSnapshot(ctx)).toMatchObject({
      items: 0,
      failed: 2,
      errors: ["neon p1: Neon API 401", "neon p2: Neon API 401"],
    });
  });

  it("counts each project swept", async () => {
    listCreds.mockResolvedValue([creds("p1", ["np-a"]), creds("p2", ["np-b"])]);
    expect(await runInfraSnapshot(ctx)).toMatchObject({ items: 2, failed: 0, note: expect.stringContaining("2 projects · 5 usage samples") });
  });

  it("logs which consumption read failed and why", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    listCreds.mockResolvedValue([creds("p1", ["np-a"])]);
    neonMock.getConsumption.mockImplementation(async (opts: Opts) => {
      if (opts.scope === "branches") throw new Error("Neon API 400 on /consumption_history/v2/branches");
      return consumption(opts);
    });
    await runInfraSnapshot(ctx);
    expect(error).toHaveBeenCalledWith(
      "infra-snapshot neon branches read failed",
      "org-dali-1",
      "Neon API 400 on /consumption_history/v2/branches",
    );
    error.mockRestore();
  });
});

describe("runInfraSnapshot Fly", () => {
  const flyCreds = (projectId: string, flyAppNames: string[]) => ({
    ...creds(projectId, [], null),
    flyOrgSlug: "dali-os",
    flyReadToken: "tok",
    flyAppNames,
  });

  beforeEach(() => {
    flyMock.getFlyInventory.mockResolvedValue({ orgSlug: "dali-os", apps: [] });
    flyMock.getFlyEgressByApp.mockResolvedValue([
      { appName: "web", egressBytes: 10 },
      { appName: "ultrasound", egressBytes: 20 },
    ]);
    flyMock.getFlyMachineHoursByApp.mockResolvedValue([{ appName: "web", machineHours: 48 }]);
    flyMock.getFlyDayByApp.mockResolvedValue([]);
  });

  it("reads a shared org once per run", async () => {
    listCreds.mockResolvedValue([flyCreds("p1", ["web"]), flyCreds("p2", ["ultrasound"])]);
    await runInfraSnapshot(ctx);
    expect(flyMock.getFlyInventory).toHaveBeenCalledTimes(1);
    expect(flyMock.getFlyEgressByApp).toHaveBeenCalledTimes(1);
    expect(flyMock.getFlyMachineHoursByApp).toHaveBeenCalledTimes(1);
  });

  it("stores the whole org on each project's snapshot", async () => {
    listCreds.mockResolvedValue([flyCreds("p1", ["web"]), flyCreds("p2", [])]);
    await runInfraSnapshot(ctx);
    expect(prismaMock.infraSnapshot.create.mock.calls.map((c) => c[0].data.projectId)).toEqual(["p1", "p2"]);
  });

  it("writes usage for every app in the org for a whole-org project", async () => {
    flyMock.getFlyInventory.mockResolvedValue({
      orgSlug: "dali-os",
      apps: [{ id: "web", name: "web", status: "deployed", machineCount: 0, machines: [], volumes: [] }],
    });
    listCreds.mockResolvedValue([{ ...flyCreds("p1", []), flyWholeOrg: true }]);
    await runInfraSnapshot(ctx);
    expect(upserts().map((u) => [u.create.projectId, u.create.scopeId, u.create.metric])).toEqual([
      ["p1", "web", "egress_bytes"],
      ["p1", "web", "machine_hours_24h"],
    ]);
  });

  it("writes usage only for each project's linked apps", async () => {
    listCreds.mockResolvedValue([flyCreds("p1", ["web"]), flyCreds("p2", ["ultrasound"]), flyCreds("p3", [])]);
    await runInfraSnapshot(ctx);
    expect(upserts().map((u) => [u.create.projectId, u.create.scopeId, u.create.metric])).toEqual([
      ["p1", "web", "egress_bytes"],
      ["p1", "web", "machine_hours_24h"],
      ["p2", "ultrasound", "egress_bytes"],
    ]);
  });

  it("records machine hours per app at the sweep time", async () => {
    listCreds.mockResolvedValue([flyCreds("p1", ["web"])]);
    await runInfraSnapshot(ctx);
    expect(upserts().find((u) => u.create.metric === "machine_hours_24h").create).toMatchObject({
      provider: "fly",
      scopeType: "fly-app",
      value: 48,
      at: now,
    });
  });

  it("still records egress when machine hours fail", async () => {
    listCreds.mockResolvedValue([flyCreds("p1", ["web"])]);
    flyMock.getFlyMachineHoursByApp.mockRejectedValue(new Error("403"));
    await runInfraSnapshot(ctx);
    expect(upserts().map((u) => u.create.metric)).toEqual(["egress_bytes"]);
  });

  it("logs a failed Prometheus read with its status", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    listCreds.mockResolvedValue([flyCreds("p1", ["web"])]);
    flyMock.getFlyEgressByApp.mockRejectedValue(new Error("Fly Prometheus 401"));
    await runInfraSnapshot(ctx);
    expect(error).toHaveBeenCalledWith("infra-snapshot fly egress read failed", "dali-os", "Fly Prometheus 401");
    error.mockRestore();
  });

  it("stores one row per app, metric and day for linked apps", async () => {
    listCreds.mockResolvedValue([flyCreds("p1", ["web"])]);
    flyMock.getFlyDayByApp.mockImplementation(async (_t: string, _o: string, day: Date) => [
      { appName: "web", metric: "requests", value: day.getUTCDate() },
      { appName: "ultrasound", metric: "requests", value: 1 },
    ]);
    await runInfraSnapshot(ctx);
    const daily = upserts().filter((u) => u.create.scopeType === "fly-app-day").map((u) => u.create);
    expect(daily).toEqual([
      expect.objectContaining({ scopeId: "web", metric: "requests", value: 24, at: new Date("2026-10-24T00:00:00Z") }),
      expect.objectContaining({ scopeId: "web", metric: "requests", value: 25, at: new Date("2026-10-25T00:00:00Z") }),
    ]);
  });

  describe("re-reading a stored day", () => {
    const yesterday = new Date("2026-10-24T00:00:00Z");
    const stored = (metric: string, value: number, scopeId = "web") => ({ scopeId, metric, value, at: yesterday });
    const reads = (values: Record<string, number>) =>
      flyMock.getFlyDayByApp.mockImplementation(async (_t: string, _o: string, day: Date) =>
        day.getTime() === yesterday.getTime()
          ? Object.entries(values).map(([metric, value]) => ({ appName: "web", metric, value }))
          : [],
      );
    const written = () =>
      upserts().filter((u) => u.create.scopeType === "fly-app-day").map((u) => [u.create.metric, u.create.value]);

    beforeEach(() => listCreds.mockResolvedValue([flyCreds("p1", ["web"])]));

    it.each([
      ["requests", { requests: 60, machine_hours: 48, p95_ms: 9000 }],
      ["machine hours", { requests: 100, machine_hours: 20, p95_ms: 9000 }],
      ["no requests at all", { machine_hours: 48, p95_ms: 9000 }],
    ])("keeps every stored metric when Fly now returns less: %s", async (_label, values) => {
      prismaMock.infraUsageSample.findMany.mockResolvedValue([stored("requests", 100), stored("machine_hours", 48)]);
      reads(values);
      await runInfraSnapshot(ctx);
      expect(written()).toEqual([]);
    });

    it("updates the day when Fly returns as much or more", async () => {
      prismaMock.infraUsageSample.findMany.mockResolvedValue([stored("requests", 100), stored("machine_hours", 48)]);
      reads({ requests: 120, machine_hours: 48, p95_ms: 300 });
      await runInfraSnapshot(ctx);
      expect(written()).toEqual([["requests", 120], ["machine_hours", 48], ["p95_ms", 300]]);
    });

    it("only holds back the app that shrank", async () => {
      prismaMock.infraUsageSample.findMany.mockResolvedValue([stored("requests", 100, "ultrasound")]);
      reads({ requests: 5 });
      await runInfraSnapshot(ctx);
      expect(written()).toEqual([["requests", 5]]);
    });
  });

  it("logs a failed day and keeps the others", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    listCreds.mockResolvedValue([flyCreds("p1", ["web"])]);
    flyMock.getFlyDayByApp
      .mockRejectedValueOnce(new Error("Fly Prometheus 429"))
      .mockResolvedValueOnce([{ appName: "web", metric: "requests", value: 5 }]);
    await runInfraSnapshot(ctx);
    expect(error).toHaveBeenCalledWith("infra-snapshot fly daily read failed", "dali-os", "Fly Prometheus 429");
    expect(upserts().filter((u) => u.create.scopeType === "fly-app-day")).toHaveLength(1);
    error.mockRestore();
  });

  it("skips a project without a read token", async () => {
    listCreds.mockResolvedValue([{ ...flyCreds("p1", ["web"]), flyReadToken: null }]);
    await runInfraSnapshot(ctx);
    expect(flyMock.getFlyInventory).not.toHaveBeenCalled();
  });
});

describe("adoptOrgSnapshot", () => {
  const snap = (projectId: string, orgId: string, tag = orgId) => ({ projectId, payload: { orgId, tag } });

  it("copies the newest other project's sweep of the same org", async () => {
    prismaMock.infraSnapshot.findMany.mockResolvedValue([snap("p2", "org-dali-1", "newest"), snap("p3", "org-dali-1", "older")]);
    expect(await adoptOrgSnapshot("p1", "neon", "org-dali-1")).toBe(true);
    expect(prismaMock.infraSnapshot.create.mock.calls[0][0].data).toEqual({
      projectId: "p1",
      provider: "neon",
      payload: { orgId: "org-dali-1", tag: "newest" },
    });
  });

  it("keeps the project's own sweep when it is already for that org", async () => {
    prismaMock.infraSnapshot.findMany.mockResolvedValue([snap("p2", "org-dali-1"), snap("p1", "org-dali-1")]);
    expect(await adoptOrgSnapshot("p1", "neon", "org-dali-1")).toBe(false);
    expect(prismaMock.infraSnapshot.create).not.toHaveBeenCalled();
  });

  it("replaces the project's sweep of a different org", async () => {
    prismaMock.infraSnapshot.findMany.mockResolvedValue([snap("p1", "org-old"), snap("p2", "org-dali-1")]);
    expect(await adoptOrgSnapshot("p1", "neon", "org-dali-1")).toBe(true);
  });

  it("does nothing for an org nobody has swept", async () => {
    prismaMock.infraSnapshot.findMany.mockResolvedValue([snap("p2", "org-other")]);
    expect(await adoptOrgSnapshot("p1", "neon", "org-new")).toBe(false);
    expect(prismaMock.infraSnapshot.create).not.toHaveBeenCalled();
  });
});

describe("refreshProjectInfra", () => {
  afterEach(() => vi.useRealTimers());

  const dailyFrom = async () => {
    await vi.waitFor(() => expect(calls().some((c) => c.granularity === "daily")).toBe(true));
    return calls().find((c) => c.granularity === "daily")!.from;
  };

  it("adopts the org's sweep, then sweeps the project with a full daily window", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
    getCreds.mockResolvedValue(creds("p1", ["np-a"]));
    prismaMock.infraSnapshot.findMany.mockResolvedValue([
      { projectId: "p2", payload: inventory("org-dali-1") },
    ]);
    await refreshProjectInfra("p1");
    expect(prismaMock.infraSnapshot.create.mock.calls[0][0].data.projectId).toBe("p1");
    await vi.waitFor(() => expect(neonMock.getNeonInventory).toHaveBeenCalledWith("org-dali-1"));
    expect(await dailyFrom()).toBe("2026-10-01T00:00:00.000Z");
  });

  it("starts the daily window at Neon's 60-day limit when last month's 1st is older", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    getCreds.mockResolvedValue(creds("p1", ["np-a"]));
    prismaMock.infraSnapshot.findMany.mockResolvedValue([]);
    await refreshProjectInfra("p1");
    expect(await dailyFrom()).toBe("2026-10-02T00:00:00.000Z");
  });

  it("does nothing when the sweep is off", async () => {
    getCreds.mockResolvedValue({ ...creds("p1", ["np-a"]), infraEnabled: false });
    await refreshProjectInfra("p1");
    expect(prismaMock.infraSnapshot.findMany).not.toHaveBeenCalled();
    expect(neonMock.getNeonInventory).not.toHaveBeenCalled();
  });

  it("does nothing for an unknown project", async () => {
    getCreds.mockResolvedValue(null);
    await refreshProjectInfra("p404");
    expect(neonMock.getNeonInventory).not.toHaveBeenCalled();
  });

  it("logs and carries on when adopting an org sweep fails", async () => {
    getCreds.mockResolvedValue({ ...creds("p1", ["np-a"]), flyOrgSlug: "fly-org" });
    const boom = new Error("db down");
    prismaMock.infraSnapshot.findMany.mockRejectedValue(boom);
    await expect(refreshProjectInfra("p1")).resolves.toBeUndefined();
    expect(logError).toHaveBeenCalledWith("infra.adopt-snapshot", boom, { projectId: "p1", provider: "fly" });
    expect(logError).toHaveBeenCalledWith("infra.adopt-snapshot", boom, { projectId: "p1", provider: "neon" });
  });

  it("does not throw when the background sweep fails", async () => {
    getCreds.mockResolvedValue(creds("p1", ["np-a"]));
    prismaMock.infraSnapshot.findMany.mockResolvedValue([]);
    neonMock.getNeonInventory.mockRejectedValue(new Error("Neon down"));
    await expect(refreshProjectInfra("p1")).resolves.toBeUndefined();
  });
});

describe("adoptOrgSnapshot Fly", () => {
  it("copies another project's sweep of the same Fly org", async () => {
    prismaMock.infraSnapshot.findMany.mockResolvedValue([
      { projectId: "p2", payload: { orgSlug: "other", apps: [] } },
      { projectId: "p3", payload: { orgSlug: "dali-os", apps: [{ name: "web" }] } },
    ]);
    expect(await adoptOrgSnapshot("p1", "fly", "dali-os")).toBe(true);
    expect(prismaMock.infraSnapshot.create.mock.calls[0][0].data).toEqual({
      projectId: "p1",
      provider: "fly",
      payload: { orgSlug: "dali-os", apps: [{ name: "web" }] },
    });
    expect(prismaMock.infraSnapshot.findMany.mock.calls[0][0].where).toEqual({ provider: "fly" });
  });
});

describe("refreshProjectInfra Fly", () => {
  it("adopts the Fly org's sweep too", async () => {
    getCreds.mockResolvedValue({ ...creds("p1", [], null), flyOrgSlug: "dali-os", flyReadToken: "tok", flyAppNames: ["web"] });
    prismaMock.infraSnapshot.findMany.mockResolvedValue([{ projectId: "p2", payload: { orgSlug: "dali-os", apps: [] } }]);
    flyMock.getFlyInventory.mockResolvedValue({ orgSlug: "dali-os", apps: [] });
    flyMock.getFlyEgressByApp.mockResolvedValue([]);
    flyMock.getFlyMachineHoursByApp.mockResolvedValue([]);
    await refreshProjectInfra("p1");
    expect(prismaMock.infraSnapshot.create.mock.calls[0][0].data).toMatchObject({ projectId: "p1", provider: "fly" });
    await vi.waitFor(() => expect(flyMock.getFlyInventory).toHaveBeenCalledWith("tok", "dali-os"));
  });
});

describe("Vaultwarden sweep", () => {
  beforeEach(() => {
    vwMock.vaultwardenConfigured.mockReturnValue(true);
    vwMock.getVaultInventory.mockResolvedValue({ orgId: "org", groups: [], members: [], collections: [] });
  });

  it("caches the org once under a fixed id, even with no projects registered", async () => {
    listCreds.mockResolvedValue([]);
    expect(await runInfraSnapshot(ctx)).toEqual({ items: 1, failed: 0, errors: [], note: "no registered projects" });
    expect(prismaMock.infraSnapshot.create.mock.calls[0][0].data).toEqual({
      projectId: "vaultwarden-org",
      provider: "vaultwarden",
      payload: { orgId: "org", groups: [], members: [], collections: [] },
    });
  });

  it("skips Vaultwarden when it isn't configured", async () => {
    vwMock.vaultwardenConfigured.mockReturnValue(false);
    expect(await refreshVaultSnapshot()).toBe(false);
    expect(vwMock.getVaultInventory).not.toHaveBeenCalled();
  });

  it("keeps sweeping Fly and Neon when Vaultwarden fails, and counts the failure", async () => {
    vwMock.getVaultInventory.mockRejectedValue(new Error("down"));
    listCreds.mockResolvedValue([creds("p1", ["np-a"])]);
    const result = await runInfraSnapshot(ctx);
    expect(neonMock.getNeonInventory).toHaveBeenCalled();
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["vault: down"] });
  });

  it("reports a failed vault sweep with no projects as a failure", async () => {
    vwMock.getVaultInventory.mockRejectedValue(new Error("down"));
    listCreds.mockResolvedValue([]);
    expect(await runInfraSnapshot(ctx)).toEqual({ items: 0, failed: 1, errors: ["vault: down"], note: "no registered projects" });
  });
});

describe("flyDailyDays", () => {
  const days = (c: { now: Date; lastSuccessAt: Date | null; lastRunAt?: Date | null }) =>
    flyDailyDays({ ...c, settings: {} }).map((d) => d.toISOString().slice(0, 10));

  it("reads the 12 days Fly keeps on the first run of a UTC day", () => {
    const out = days({ now, lastSuccessAt: new Date("2026-10-24T23:00:00Z") });
    expect(out).toHaveLength(12);
    expect(out[0]).toBe("2026-10-14");
    expect(out[11]).toBe("2026-10-25");
  });

  it("reads them all on the very first run", () => {
    expect(days({ now, lastSuccessAt: null })).toHaveLength(12);
  });

  it("does not re-read the window on every run while a partial failure holds back lastSuccessAt", () => {
    const out = days({ now, lastSuccessAt: new Date("2026-10-20T11:00:00Z"), lastRunAt: new Date("2026-10-25T10:00:00Z") });
    expect(out).toEqual(["2026-10-24", "2026-10-25"]);
  });

  it("re-reads on the first run of a day by lastRunAt", () => {
    expect(days({ now, lastSuccessAt: new Date("2026-10-20T09:00:00Z"), lastRunAt: new Date("2026-10-24T23:00:00Z") })).toHaveLength(12);
  });

  it("reads yesterday and today on later runs that day", () => {
    expect(days({ now, lastSuccessAt: new Date("2026-10-25T11:00:00Z") })).toEqual(["2026-10-24", "2026-10-25"]);
  });
});

describe("runInfraSnapshot Fly token failures", () => {
  const flyCreds = { ...creds("p1", [], null), flyOrgSlug: "dali-os", flyReadToken: "tok" };
  const snapshotWrites = () => prismaMock.infraSnapshot.create.mock.calls.map((c) => c[0].data);

  beforeEach(() => {
    listCreds.mockResolvedValue([flyCreds]);
    flyMock.getFlyEgressByApp.mockResolvedValue([]);
    flyMock.getFlyMachineHoursByApp.mockResolvedValue([]);
    flyMock.getFlyDayByApp.mockResolvedValue([]);
  });

  it.each([401, 403])("records a fly-error snapshot when Fly answers %i", async (status) => {
    flyMock.getFlyInventory.mockRejectedValue(new flyMock.FlyApiError(status, "no"));
    await runInfraSnapshot(ctx);
    expect(snapshotWrites()).toEqual([
      { projectId: "p1", provider: "fly-error", payload: { status, at: now.toISOString() } },
    ]);
  });

  it("does not record a token failure for other errors", async () => {
    flyMock.getFlyInventory.mockRejectedValue(new flyMock.FlyApiError(500, "boom"));
    await runInfraSnapshot(ctx);
    expect(snapshotWrites()).toEqual([]);
  });

  it("counts a failed Fly sweep and sweeps nothing", async () => {
    flyMock.getFlyInventory.mockRejectedValue(new flyMock.FlyApiError(401, "Fly 401"));
    expect(await runInfraSnapshot(ctx)).toMatchObject({ items: 0, failed: 1, errors: ["fly p1: Fly 401"] });
  });

  it("counts a good Fly sweep as one provider swept", async () => {
    flyMock.getFlyInventory.mockResolvedValue({ orgSlug: "dali-os", apps: [] });
    expect(await runInfraSnapshot(ctx)).toMatchObject({ items: 1, failed: 0 });
  });

  it("clears the fly-error snapshot after a good sweep", async () => {
    flyMock.getFlyInventory.mockResolvedValue({ orgSlug: "dali-os", apps: [] });
    await runInfraSnapshot(ctx);
    expect(prismaMock.infraSnapshot.deleteMany).toHaveBeenCalledWith({ where: { projectId: "p1", provider: "fly-error" } });
  });
});

describe("runInfraSnapshot Neon access sync", () => {
  const a = creds("a", ["np-a"]);
  const b = creds("b", ["np-b"]);
  const c = creds("c", ["np-c"]);
  const none = creds("none", []);

  beforeEach(() => {
    listCreds.mockResolvedValue([a, b, c, none]);
    prismaMock.infraSnapshot.findMany.mockResolvedValue([]);
  });

  const synced = () => syncAccess.mock.calls.map((call) => call[0].id);

  it.each(["staging", "dev"])("stays off on %s, which restores prod's data and shares its key", async (env) => {
    appEnv.mockReturnValue(env);
    await runInfraSnapshot(ctx);
    expect(syncAccess).not.toHaveBeenCalled();
  });

  it("stays off without the Neon key", async () => {
    neonMock.neonConfigured.mockReturnValue(false);
    await runInfraSnapshot(ctx);
    expect(syncAccess).not.toHaveBeenCalled();
  });

  it("skips projects with no linked databases", async () => {
    await runInfraSnapshot({ ...ctx, settings: { neonAccessPerRun: 10 } });
    expect(synced().sort()).toEqual(["a", "b", "c"]);
  });

  it("syncs the least recently synced projects first, up to the per-run limit", async () => {
    prismaMock.infraSnapshot.findMany.mockImplementation(async (q: { where: { provider: string } }) =>
      q.where.provider === "neon-access"
        ? [
            { projectId: "a", fetchedAt: new Date("2026-10-25T10:00:00Z") },
            { projectId: "b", fetchedAt: new Date("2026-10-25T08:00:00Z") },
          ]
        : [],
    );
    await runInfraSnapshot({ ...ctx, settings: { neonAccessPerRun: 2 } });
    expect(synced()).toEqual(["c", "b"]);
  });

  it("counts a project whose access changes partly failed", async () => {
    syncAccess.mockResolvedValue({ invited: 0, granted: 1, revoked: 0, failed: 2, payload: { grants: {} } });
    const result = await runInfraSnapshot({ ...ctx, settings: { neonAccessPerRun: 1 } });
    expect(result.failed).toBe(1);
    expect(result.errors).toContain("neon access a: 2 access changes failed");
    expect(result.note).toContain("neon access 0 of 1 synced, 1 changes");
  });

  it("stores the result and keeps going when one project fails", async () => {
    syncAccess.mockRejectedValueOnce(new Error("neon down"));
    syncAccess.mockResolvedValue({ invited: 0, granted: 1, revoked: 0, failed: 0, payload: { grants: { "np-b": ["ada@example.edu"] } } });
    const result = await runInfraSnapshot({ ...ctx, settings: { neonAccessPerRun: 2 } });
    expect(result.errors).toContain("neon access a: neon down");
    expect(result.note).toContain("neon access 1 of 2 synced");
    expect(prismaMock.infraSnapshot.create.mock.calls.map((x) => x[0].data)).toContainEqual({
      projectId: "b",
      provider: "neon-access",
      payload: { grants: { "np-b": ["ada@example.edu"] } },
    });
  });
});

describe("runInfraSnapshot console follow-up", () => {
  beforeEach(() => {
    listCreds.mockResolvedValue([creds("a", ["np-a"])]);
    prismaMock.infraSnapshot.findMany.mockResolvedValue([]);
    quotaAlerts.mockResolvedValue(2);
    needsCount.mockResolvedValue(5);
  });

  it("sends the limit alerts and refreshes the nav count once the sweep is cached", async () => {
    const result = await runInfraSnapshot(ctx);
    expect(quotaAlerts).toHaveBeenCalledWith(ctx.now);
    expect(needsCount).toHaveBeenCalledWith(ctx.now);
    expect(result.note).toContain("2 limit alerts · 5 need you");
  });

  it("keeps the sweep and counts the failure when the alerts fail", async () => {
    quotaAlerts.mockRejectedValue(new Error("notify down"));
    const result = await runInfraSnapshot(ctx);
    expect(needsCount).toHaveBeenCalled();
    expect(result.note).toContain("limit alerts failed");
    expect(result.errors).toContain("limit alerts: notify down");
    expect(result.items).toBe(1);
  });

  it("keeps the sweep and counts the failure when the count fails", async () => {
    needsCount.mockRejectedValue(new Error("db down"));
    const result = await runInfraSnapshot(ctx);
    expect(result.errors).toContain("needs-you count: db down");
  });
});
